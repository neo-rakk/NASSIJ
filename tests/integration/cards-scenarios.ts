import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { chromium } from 'playwright-core';
import AxeBuilder from '@axe-core/playwright';
import type { FastifyInstance } from 'fastify';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import sharp from 'sharp';
import { createRequire } from 'node:module';
import type { AssociationConfig } from '../../apps/nassij/src/config.ts';
import { encodeCard, encodeTicket } from '../../apps/nassij/src/cards/token.ts';
import { civilMajority } from '../../apps/nassij/src/identity/civil.ts';
import { civilToday } from '../../apps/nassij/src/profile.ts';
import { membershipFees } from './membership-fee.ts';
import { harness } from './identity-consolidation.ts';

export async function cardsScenarios(app: FastifyInstance, pool: Pool, config: AssociationConfig, expired: string, pro: boolean,
  switchEdition?: (edition: 'essentiel' | 'pro') => Promise<void>) {
  const jsQR = createRequire(import.meta.url)('jsqr') as
    (pixels: Uint8ClampedArray, width: number, height: number) => { data: string } | null;
  const h = harness(app,pool,config);
  const user = async (name: string, ...permissions: string[]) => {
    const account = await h.actor(name);
    for (const permission of permissions) await h.mandate(account.personId,permission);
    return { ...account, cookie: await h.fixtureSession(account.accountId) };
  };
  const member = await user('carte-membre');
  const unknown = await user('carte-tiers');
  const clerk = await user('carte-agent','membership.manage','activities.manage','registration.decide',
    'cards.access.manage','cards.access.check','access.delegate');
  const verifier = await user('carte-controle','cards.verify');
  const archivist = await user('carte-archives','archives.read');
  const [memberships] = await pool.execute('INSERT INTO identity_membership (id,person_id,effective_from,reference) VALUES (?, ?, UTC_TIMESTAMP(3), ?)',
    [randomUUID(),member.personId,'RECETTE-CARTES']);
  assert.ok(memberships);
  await pool.execute('INSERT INTO person_civil (person_id,birth_date,reference) VALUES (?,?,?)',[member.personId,'1990-01-01','RECETTE-CARTES']);
  const post = (url: string, cookie: string, payload: Record<string,unknown>) => h.call(url,'POST',payload,cookie);
  const get = (url: string, cookie?: string) => h.call(url,'GET',undefined,cookie);
  const issue = { action: 'issue', person: member.personId, end: civilToday(new Date(Date.now()+86400000)) };
  const [route, verify, advanced] = ['/api/v1/cards/commands','/api/v1/cards/verify','/api/v1/cards/pro'] as const;
  assert.equal((await post(route,unknown.cookie,issue)).statusCode,403);
  assert.equal((await post(route,clerk.cookie,issue)).statusCode,200);
  const list = async () => (await pool.execute<(RowDataPacket & {id:string})[]>(
    "SELECT id FROM member_card WHERE person_id=? AND state='issued'",[member.personId]))[0][0]!.id;
  const original = await list();
  assert.equal((await get('/cards/show/'+ original,unknown.cookie)).statusCode,404);
  const view = await get('/cards/show/'+ original +'?lang=ar',member.cookie);
  assert.equal(view.statusCode,200);
  assert.match(view.body,/dir="rtl"/);
  const originalPng = await get('/cards/show/'+ original +'/qr.png',member.cookie);
  assert.equal(originalPng.statusCode,200);
  const codeOf = async (raw: Buffer) => {
    const {data,info} = await sharp(raw).ensureAlpha().raw().toBuffer({resolveWithObject:true});
    const decoded = jsQR(new Uint8ClampedArray(data),info.width,info.height);
    assert.ok(decoded?.data);
    return decoded.data;
  };
  const code = await codeOf(originalPng.rawPayload);
  assert.equal((await post(verify,unknown.cookie,{code})).statusCode,403);
  assert.equal((await post(verify,verifier.cookie,{code})).json().state,'active');
  assert.doesNotMatch((await post(verify,verifier.cookie,{code:'pas un code'})).body,/carte-membre/);
  const simpleAudit=async()=>(await pool.execute<(RowDataPacket & {account_id:string;subject_id:string|null;reference:string})[]>(
    "SELECT account_id,subject_id,reference FROM identity_event WHERE action='card.simple-verified'"))[0];
  const ordinaryAudit=await simpleAudit();
  assert.equal(ordinaryAudit.length,2);
  assert.deepEqual(ordinaryAudit.map(x=>x.reference).sort(),['ordinary:active','ordinary:invalid']);
  assert.ok(ordinaryAudit.every(x=>x.account_id===verifier.accountId&&x.subject_id===null));
  assert.ok(!JSON.stringify(ordinaryAudit).includes(code));
  assert.ok(!JSON.stringify(ordinaryAudit).includes(member.personId));
  assert.ok(!JSON.stringify(ordinaryAudit).includes(original));

  const scannerAdmin = '/api/v1/cards/scanners';
  const scanRoute = '/api/v1/scan';
  const advancedScan = '/api/v1/scan/advanced';
  const scope = (account:string,kind:string,target:string, action='scope.add') => post(scannerAdmin,clerk.cookie,{action,account,kind,target});
  const scanned = (cookie:string,kind:string,target:string, presented=code) => post(advancedScan,cookie,{scope:kind+':'+target,code:presented});
  const future = new Date(Date.now()+86400000).toISOString();
  const past = new Date(Date.now()-86400000).toISOString();
  const earlier = new Date(Date.now()-2*86400000).toISOString();
  const period = (account:string,dates:Record<string,string> = {}) => post(scannerAdmin,clerk.cookie,{action:'period',account,...dates});
  const createScanner = (name: string) => post(scannerAdmin,clerk.cookie,{action:'create',name,email:name+'@example.invalid',startsAt:future});
  assert.equal((await post(scannerAdmin,clerk.cookie,{action:'create',name:'Invalide',email:'invalid-period@example.invalid',startsAt:future,endsAt:past})).statusCode,422);
  assert.equal((await post(scannerAdmin,verifier.cookie,{action:'create',name:'Interdit',email:'interdit@example.invalid'})).statusCode,403);
  const [firstScan, secondScan] = await Promise.all([createScanner('scanner-un'), createScanner('scanner-deux')]);
  const success = [firstScan,secondScan].filter((x) => x.statusCode === 200);
  assert.equal(success.length,pro ? 2 : 1);
  if (!pro) assert.equal([firstScan,secondScan].find(x => x.statusCode !== 200)?.json().error,'SCAN_ACCOUNT_LIMIT');
  const enrollScanner = async (response: typeof firstScan, name: string) => {
    assert.equal(response.statusCode,200,response.body);
    assert.equal(response.headers['cache-control'],'no-store');
    const result = response.json();
    const totp = await h.consume(result.invitation,name+'@example.invalid');
    return { id: result.accountId as string, cookie: await h.login(name+'@example.invalid',totp) };
  };
  const first = firstScan.statusCode === 200
    ? await enrollScanner(firstScan,'scanner-un') : await enrollScanner(secondScan,'scanner-deux');
  const [linked] = await pool.execute<RowDataPacket[]>('SELECT account_id FROM account_person WHERE account_id=?',[first.id]);
  assert.equal(linked.length,0);
  assert.equal((await get('/scan',first.cookie)).statusCode,403);
  assert.equal((await post(scanRoute,first.cookie,{code})).statusCode,403);
  if (!pro) assert.equal((await createScanner('scanner-quota-futur')).statusCode,409);
  assert.equal((await post(scannerAdmin,verifier.cookie,{action:'period',account:first.id})).statusCode,403);
  assert.equal((await period(first.id,{startsAt:future,endsAt:past})).statusCode,422);
  assert.equal((await period(first.id,{startsAt:earlier,endsAt:past})).statusCode,200);
  assert.equal((await post(scanRoute,first.cookie,{code})).statusCode,403);
  assert.equal((await period(first.id,{startsAt:past,endsAt:future})).statusCode,200);
  const adminView = await get('/cards/scanners?lang=ar',clerk.cookie);
  assert.match(adminView.body,/dir="rtl"/);
  assert.match(adminView.body,/name="startsAt"/);
  assert.match(adminView.body,/name="endsAt"/);
  assert.equal((await post(scanRoute,first.cookie,{code})).json().state,'active');
  assert.equal((await period(first.id)).statusCode,200);
  const scannerHome = await get('/private',first.cookie);
  assert.match(String(scannerHome.headers.location),/^\/scan\?/);
  const scanView = await get('/scan?lang=ar',first.cookie);
  assert.equal(scanView.statusCode,200,scanView.body);
  assert.match(scanView.body,/dir="rtl"/);
  assert.doesNotMatch(scanView.body,/href="\/(identity|finance|cards\/pro|governance|dashboard)\?/);
  assert.equal((await post(scanRoute,first.cookie,{code})).json().state,'active');
  assert.equal((await scanned(first.cookie,'session',randomUUID())).statusCode,pro ? 403 : 409);
  assert.equal((await scope(first.id,'session',randomUUID())).statusCode,pro ? 404 : 409);
  assert.equal((await post(scanRoute,verifier.cookie,{code})).statusCode,403);
  assert.doesNotMatch((await post(scanRoute,first.cookie,{code:'invalide'})).body,/carte-membre/);
  const dedicatedAudit=(await simpleAudit()).filter(x=>x.account_id===first.id);
  assert.ok(dedicatedAudit.some(x=>x.reference==='dedicated:active'));
  assert.equal(dedicatedAudit.filter(x=>x.reference==='dedicated:invalid').length,1);
  assert.ok(dedicatedAudit.every(x=>x.subject_id===null));
  assert.ok(!JSON.stringify(dedicatedAudit).includes(code));
  assert.ok(!JSON.stringify(dedicatedAudit).includes(member.personId));
  assert.equal((await get('/identity',first.cookie)).statusCode,403);
  assert.equal((await get('/cards/scanners',first.cookie)).statusCode,403);
  assert.equal((await post(verify,first.cookie,{code})).statusCode,403);
  assert.equal((await post(advanced,first.cookie,{action:'point.add',label:'Interdit',zone:'Interdit',starts:'10:00',ends:'11:00',scope:'members'})).statusCode,pro ? 403 : 409);
  // API and resource reads: a scanner principal is never an ordinary individual.
  for (const path of ['/api/v1/identity/me','/api/v1/identity/review','/finance/mine',
    '/activities/mine','/api/v1/activities/attestations/mine','/cards/tickets/mine',
    '/cards/member/'+member.personId,'/cards/show/'+original,'/cards/show/'+original+'/qr.png',
    '/cards/photo/'+member.personId,'/cards/template','/cards/retention','/api/v1/cards/retention']) {
    const denied=await get(path,first.cookie);
    assert.ok([401,403,404,409].includes(denied.statusCode),path+' '+denied.statusCode);
    assert.doesNotMatch(denied.body,/carte-membre|NASSIJ1:/);
  }
  assert.equal((await post('/api/v1/identity/archive',first.cookie,{})).statusCode,403);
  let other: { id: string; cookie: string } | undefined;
  if (pro) {
    other = await enrollScanner(secondScan,'scanner-deux');
    assert.equal((await period(other.id)).statusCode,200);
    assert.equal((await post(scanRoute,other.cookie,{code})).json().state,'active');
  } else if (switchEdition) {
    await switchEdition('pro');
    other = await enrollScanner(await createScanner('scanner-trois'),'scanner-trois');
    assert.equal((await period(other.id)).statusCode,200);
    assert.equal((await post(scanRoute,other.cookie,{code})).json().state,'active');
    const temporaryPoint = await post(advanced,clerk.cookie,{action:'point.add',label:'Point de déclassement',zone:'Recette',starts:'00:00',ends:'23:59',scope:'members'});
    assert.equal(temporaryPoint.statusCode,200,temporaryPoint.body);
    assert.equal((await scope(first.id,'access',temporaryPoint.json().id)).statusCode,200);
    assert.equal((await post(scannerAdmin,clerk.cookie,{action:'identify',account:first.id,enabled:'no'})).statusCode,200);
    assert.equal((await post(scanRoute,first.cookie,{code})).statusCode,403);
    assert.equal((await scanned(first.cookie,'access',temporaryPoint.json().id)).statusCode,200);
    await switchEdition('essentiel');
    assert.equal((await scanned(first.cookie,'access',temporaryPoint.json().id)).statusCode,409);
    assert.equal((await post(scanRoute,first.cookie,{code})).json().state,'active');
    assert.equal((await post(scanRoute,other.cookie,{code})).json().error,'SCAN_ACCOUNT_LIMIT');
    assert.equal((await post(scannerAdmin,clerk.cookie,{action:'primary',account:other.id})).statusCode,200);
    assert.equal((await post(scanRoute,first.cookie,{code})).json().error,'SCAN_ACCOUNT_LIMIT');
    assert.equal((await post(scanRoute,other.cookie,{code})).json().state,'active');
    assert.equal((await post(scannerAdmin,clerk.cookie,{action:'primary',account:first.id})).statusCode,200);
  }
  if (other) {
    assert.equal((await post(scannerAdmin,clerk.cookie,{action:'revoke',account:other.id})).statusCode,200);
    assert.equal((await post(scanRoute,other.cookie,{code})).statusCode,401);
  }
  const renewed = await post(scannerAdmin,clerk.cookie,{action:'reinvite',account:first.id});
  assert.equal(renewed.statusCode,200,renewed.body);
  assert.equal((await post(scanRoute,first.cookie,{code})).statusCode,401);
  const firstName = firstScan.statusCode === 200 ? 'scanner-un' : 'scanner-deux';
  // Re-enrolment replaces the factor and invalidates the previous session.
  const reactivated = await enrollScanner(renewed,firstName);
  assert.equal(reactivated.id,first.id);
  assert.equal((await post(scanRoute,reactivated.cookie,{code})).json().state,'active');

  const upload = async (buffer: Buffer,cookie: string,person=member.personId,remoteAddress?:string) => {
    const boundary = 'recette-card';
    const payload=Buffer.concat([Buffer.from('--'+boundary+'\r\nContent-Disposition: form-data; name="photo"; filename="photo.jpg"\r\nContent-Type: image/jpeg\r\n\r\n'),
      buffer,Buffer.from('\r\n--'+boundary+'--\r\n')]);
    return app.inject({method:'POST',url:'/cards/member/'+person+'/photo',payload,...(remoteAddress?{remoteAddress}:{}),
      headers:{origin:config.origin,cookie,'content-type':'multipart/form-data; boundary='+boundary}});
  };
  const fake = await sharp({create:{width:400,height:320,channels:3,background:'#48734d'}})
    .withMetadata({orientation:6}).jpeg().toBuffer();
  assert.match(String((await upload(Buffer.from('<svg/>'),member.cookie)).headers.location),/DOCUMENT_TYPE_REFUSED/);
  assert.match(String((await upload(fake,unknown.cookie)).headers.location),/IDENTITY_ACCESS_DENIED/);
  assert.equal((await upload(fake,member.cookie)).statusCode,303);
  const [[pending]] = await pool.execute<(RowDataPacket & {version_id:string;pending:Buffer})[]>(
    'SELECT version_id,pending FROM member_card_photo WHERE person_id=?',[member.personId]);
  const meta = await sharp(pending!.pending).metadata();
  assert.equal(meta.format,'webp');
  assert.equal(meta.width,320);
  assert.equal(meta.height,320);
  assert.equal(meta.exif,undefined);
  assert.equal((await get('/cards/photo/'+member.personId+'/pending',member.cookie)).statusCode,404);
  assert.equal((await post(route,clerk.cookie,{action:'photo-decision',person:member.personId,version:pending!.version_id,
    decision:'approved'})).statusCode,200);
  const portrait = await get('/cards/photo/'+member.personId,member.cookie);
  assert.equal(portrait.headers['content-type'],'image/webp');
  assert.deepEqual(portrait.rawPayload,pending!.pending);
  assert.equal((await get('/cards/photo/'+member.personId,unknown.cookie)).statusCode,404);
  const parent = await user('carte-representant');
  const payer = await user('carte-payeur');
  const family = await h.create('family.create','Famille carte fictive');
  const request = randomUUID();
  await pool.execute(`INSERT INTO family_request (id,version,person_id,submitted_by,to_family_id,state,reason_ref)
    VALUES (?,1,?,?,?,'applied','RECETTE')`,[request,member.personId,clerk.personId,family]);
  await pool.execute(`INSERT INTO family_link (id,person_id,family_id,request_id,started_at)
    VALUES (UUID(),?,?,?,UTC_TIMESTAMP(3))`,[member.personId,family,request]);
  await h.represent(member.personId,parent.personId,family);
  await h.represent(member.personId,payer.personId,family,'pay');
  assert.equal((await get('/cards/member/'+member.personId,parent.cookie)).statusCode,200);
  assert.equal((await get('/cards/photo/'+member.personId,payer.cookie)).statusCode,404);
  assert.equal((await upload(fake,parent.cookie)).statusCode,303);
  await pool.execute("UPDATE family_authority SET revoked_at=UTC_TIMESTAMP(3) WHERE person_id=? AND agent_id=?",
    [member.personId,parent.personId]);
  assert.equal((await get('/cards/member/'+member.personId,parent.cookie)).statusCode,404);
  assert.match(String((await upload(fake,parent.cookie)).headers.location),/IDENTITY_ACCESS_DENIED/);
  assert.deepEqual((await get('/cards/photo/'+member.personId,member.cookie)).rawPayload,portrait.rawPayload);

  // A minor's real card, independent of the adult scenario. Separate payer and
  // representative. Expired authority must be re-checked on every direct route.
  const minor=await user('carte-mineur-fictif');
  const birth=new Date();
  birth.setUTCFullYear(birth.getUTCFullYear()-10);
  await pool.execute('INSERT INTO person_civil (person_id,birth_date,reference) VALUES (?,?,?)',
    [minor.personId,civilToday(birth),'RECETTE-MINEUR']);
  const minorMembership=randomUUID();
  await pool.execute('INSERT INTO identity_membership (id,person_id,effective_from,reference) VALUES (?,?,UTC_TIMESTAMP(3)-INTERVAL 1 DAY,?)',
    [minorMembership,minor.personId,'RECETTE-MINEUR']);
  const minorRequest=randomUUID();
  await pool.execute(`INSERT INTO family_request(id,version,person_id,submitted_by,to_family_id,state,reason_ref)
    VALUES (?,1,?,?,?,'applied','RECETTE')`,[minorRequest,minor.personId,clerk.personId,family]);
  await pool.execute(`INSERT INTO family_link(id,person_id,family_id,request_id,started_at)
    VALUES (UUID(),?,?,?,UTC_TIMESTAMP(3))`,[minor.personId,family,minorRequest]);
  const minorAuthority=await h.represent(minor.personId,parent.personId,family);
  await h.represent(minor.personId,payer.personId,family,'pay');
  const minorIssue={...issue,person:minor.personId};
  const issueMinor=async()=>{
    assert.equal((await post(route,clerk.cookie,minorIssue)).statusCode,200);
    const [[row]]=await pool.execute<(RowDataPacket & {id:string})[]>("SELECT id FROM member_card WHERE person_id=? AND state='issued'",[minor.personId]);
    assert.ok(row);
    const url='/cards/show/'+row.id+'/qr.png';
    const response=await get(url,minor.cookie);
    assert.equal(response.statusCode,200,response.body);
    return {id:row.id,code:await codeOf(response.rawPayload)};
  };
  const minorCard=await issueMinor();
  const minorPage='/cards/member/'+minor.personId;
  const minorShow='/cards/show/'+minorCard.id;
  const minorPhoto='/cards/photo/'+minor.personId;
  assert.match(String((await upload(fake,minor.cookie,minor.personId,'192.0.2.241')).headers.location),/IDENTITY_ACCESS_DENIED/);
  const permitted=await upload(fake,parent.cookie,minor.personId,'192.0.2.242');
  assert.equal(permitted.statusCode,303);
  assert.doesNotMatch(String(permitted.headers.location),/error=/);
  const [[minorPending]]=await pool.execute<(RowDataPacket & {version_id:string})[]>('SELECT version_id FROM member_card_photo WHERE person_id=?',[minor.personId]);
  assert.ok(minorPending);
  assert.equal((await post(route,clerk.cookie,{action:'photo-decision',person:minor.personId,version:minorPending.version_id,decision:'approved'})).statusCode,200);
  for(const url of [minorPage,minorShow,minorShow+'/qr.png',minorPhoto]){
    assert.equal((await get(url,parent.cookie)).statusCode,200,url);
    assert.equal((await get(url,payer.cookie)).statusCode,404,url);
  }
  assert.match((await get('/cards',parent.cookie)).body,/carte-mineur-fictif/);
  assert.equal((await post('/cards/print',parent.cookie,{ids:minorCard.id})).statusCode,403);
  await pool.execute('UPDATE family_authority SET ends_at=starts_at+INTERVAL 1 SECOND WHERE id=?',[minorAuthority]);
  for(const url of [minorPage,minorShow,minorShow+'/qr.png',minorPhoto]){
    assert.equal((await get(url,parent.cookie)).statusCode,404,url);
  }
  assert.doesNotMatch((await get('/cards',parent.cookie)).body,/carte-mineur-fictif/);
  assert.match(String((await upload(fake,parent.cookie,minor.personId,'192.0.2.242')).headers.location),/IDENTITY_ACCESS_DENIED/);
  // A new, still valid representation recorded before majority also lapses at
  // majority. The separate payer must never gain card/portrait visibility.
  await h.represent(minor.personId,parent.personId,family);
  assert.equal((await get(minorShow,parent.cookie)).statusCode,200);
  const ageOfMajority=new Date();
  ageOfMajority.setUTCFullYear(ageOfMajority.getUTCFullYear()-civilMajority);
  ageOfMajority.setUTCDate(ageOfMajority.getUTCDate()-1);
  await pool.execute('UPDATE person_civil SET birth_date=? WHERE person_id=?',[civilToday(ageOfMajority),minor.personId]);
  // Record the fixture as granted during minority (before the birthday).
  await pool.execute("UPDATE family_authority SET starts_at=UTC_TIMESTAMP(3)-INTERVAL 10 DAY WHERE person_id=? AND agent_id=? AND ends_at>UTC_TIMESTAMP(3)",
    [minor.personId,parent.personId]);
  assert.equal((await get(minorShow,parent.cookie)).statusCode,404);
  assert.equal((await get(minorPhoto,parent.cookie)).statusCode,404);

  const assertedState=async(card:{id:string;code:string},state:string)=>{
    for(const [url,cookie] of [[verify,verifier.cookie],[scanRoute,reactivated.cookie]] as const){
      const result=await post(url,cookie,{code:card.code});
      assert.equal(result.statusCode,200,result.body);
      assert.deepEqual(result.json(),{state});
    }
    assert.equal((await get('/cards/show/'+card.id+'/qr.png',minor.cookie)).statusCode,404);
    const archive=await get('/cards/show/'+card.id+'?lang=ar',minor.cookie);
    assert.equal(archive.statusCode,200);
    assert.doesNotMatch(archive.body,/class="print-qr"/);
  };
  // Real authorized loss/revocation commands; a saved copy of a QR cannot
  // regain validity. Repeat transitions fail closed.
  const lost={action:'lost',person:minor.personId,card:minorCard.id,reason:'RECETTE-PERTE'};
  assert.equal((await post(route,parent.cookie,lost)).statusCode,403);
  assert.equal((await post(route,clerk.cookie,lost)).statusCode,200);
  assert.equal((await post(route,clerk.cookie,lost)).statusCode,409);
  await assertedState(minorCard,'lost');
  const revokedCard=await issueMinor();
  assert.equal((await post(route,clerk.cookie,{action:'revoke',person:minor.personId,card:revokedCard.id,reason:'RECETTE-RETRAIT'})).statusCode,200);
  await assertedState(revokedCard,'revoked');
  const expiredCopy=await issueMinor();
  await pool.execute('UPDATE member_card SET expires_on=DATE(UTC_TIMESTAMP()+INTERVAL 1 HOUR)-INTERVAL 1 DAY WHERE id=?',[expiredCopy.id]);
  await assertedState(expiredCopy,'expired');
  const endedCard=await issueMinor();
  await pool.execute('UPDATE identity_membership SET ended_at=UTC_TIMESTAMP(3) WHERE id=?',[minorMembership]);
  await assertedState(endedCard,'membership-ended');

  const templateRoute='/api/v1/cards/template';
  const templateInput={subtitleFr:'Club fictif',subtitleAr:'نادي افتراضي',accent:'#234567',layout:'compact',showLogo:'no',showPhoto:'no'};
  assert.equal((await post(templateRoute,verifier.cookie,templateInput)).statusCode,403);
  assert.equal((await get('/cards/template/preview',member.cookie)).statusCode,403);
  assert.equal((await post(templateRoute,clerk.cookie,{...templateInput,accent:'red; color:red'})).statusCode,422);
  assert.equal((await post(templateRoute,clerk.cookie,templateInput)).statusCode,200);
  const customized=await get('/cards/show/'+original+'?lang=ar',member.cookie);
  assert.match(customized.body,/نادي افتراضي/);
  assert.match(customized.body,/card-compact/);
  assert.doesNotMatch(customized.body,/class="print-photo"/);
  assert.match(customized.body,/class="print-qr"/);
  const customizedFr=await get('/cards/show/'+original+'?lang=fr',member.cookie);
  assert.match(customizedFr.body,/Club fictif/);
  const sheet=await post('/cards/print?lang=fr',clerk.cookie,{ids:original});
  assert.equal(sheet.statusCode,200,sheet.body);
  assert.match(sheet.body,/paper=a4/);
  assert.match(sheet.body,/card-compact/);
  assert.match(sheet.body,/Club fictif/);
  assert.equal(await codeOf((await get('/cards/show/'+original+'/qr.png',member.cookie)).rawPayload),code);
  assert.match((await get('/cards/cards.css?print=1',member.cookie)).body,/#234567/);
  const preview=await get('/cards/template/preview?lang=ar',clerk.cookie);
  assert.match(preview.body,/معاينة غير صالحة/);
  assert.doesNotMatch(preview.body,/carte-membre/);
  assert.doesNotMatch(preview.body,/data-print/);
  const previewCode=await codeOf((await get('/cards/template/preview-qr.png',clerk.cookie)).rawPayload);
  assert.equal(previewCode,'NASSIJ-DIAG-V1');
  assert.equal((await post(verify,verifier.cookie,{code:previewCode})).json().state,'invalid');

  const local = new URL(config.origin);
  await app.listen({host:local.hostname,port:Number(local.port)});
  const executablePath = process.env.NASSIJ_TEST_CHROME;
  assert.ok(executablePath);
  const browser = await chromium.launch({executablePath,headless:true});
  try {
    const ctx = await browser.newContext({viewport:{width:375,height:800}});
    const [name,value] = member.cookie.split('=');
    await ctx.addCookies([{name:name!,value:value!,url:config.origin}]);
    const tab = await ctx.newPage();
    const cardResponse = await tab.goto(config.origin+'/cards/show/'+original+'?lang=ar');
    assert.equal(cardResponse?.status(),200);
    assert.equal(await tab.locator('html').getAttribute('dir'),'rtl');
    const layout = tab.locator('.member-card');
    assert.equal(await layout.count(),1);
    assert.match(await layout.getAttribute('class')??'',/card-compact/);
    assert.equal(await layout.locator('.print-photo').count(),0);
    const dimensions = await layout.boundingBox();
    assert.ok(dimensions && Math.abs(dimensions.width - 85.6 * 96 / 25.4) < 1);
    const pdf = await tab.pdf({preferCSSPageSize:true,printBackground:true});
    assert.equal(pdf.subarray(0,4).toString(),'%PDF');
    await ctx.close();
    const scanContext = await browser.newContext({ viewport: { width: 375, height: 800 } });
    const [scanName, scanValue] = verifier.cookie.split('=');
    await scanContext.addCookies([{ name: scanName!, value: scanValue!, url: config.origin }]);
    const scanTab = await scanContext.newPage();
    await scanTab.goto(config.origin + '/cards?lang=ar');
    const input = scanTab.locator('input[name=code]');
    await input.focus();
    // Keyboard-wedge reader: characters and Enter, no camera or device dependency.
    await scanTab.keyboard.type(code);
    await Promise.all([scanTab.waitForNavigation(), input.press('Enter')]);
    assert.match(await scanTab.locator('section p[role=status]').first().innerText(), /carte-membre/);
    assert.equal(await input.inputValue(), '');
    assert.equal(await input.evaluate((element) => element === element.ownerDocument.activeElement), true);
    await input.fill(code);
    await scanTab.locator('[data-qr-file]').setInputFiles({ name: 'invalid.png', mimeType: 'image/png', buffer: Buffer.from('invalid') });
    await scanTab.locator('[data-camera-status]').waitFor({ state: 'visible' });
    assert.equal(await input.inputValue(), '');
    await scanContext.close();
    const operatorContext = await browser.newContext({viewport:{width:375,height:800}});
    const [operatorName,operatorValue] = reactivated.cookie.split('=');
    await operatorContext.addCookies([{name:operatorName!,value:operatorValue!,url:config.origin}]);
    const operator = await operatorContext.newPage();
    await operator.addInitScript(() => {
      const original = AudioContext.prototype.createOscillator;
      AudioContext.prototype.createOscillator = function () {
        const node = original.call(this);
        const start = node.start.bind(node);
        node.start = (when?: number) => {
          document.documentElement.dataset.testTone = String(node.frequency.value);
          start(when);
        };
        return node;
      };
    });
    const operatorResponse = await operator.goto(config.origin+'/scan?lang=ar');
    assert.match(operatorResponse?.headers()['content-security-policy'] ?? '', /connect-src 'self'/);
    assert.match(cardResponse?.headers()['content-security-policy'] ?? '', /default-src 'none'/);
    assert.doesNotMatch(cardResponse?.headers()['content-security-policy'] ?? '', /connect-src/);
    assert.equal(await operator.locator('html').getAttribute('dir'),'rtl');
    const desk = operator.locator('[data-scan-desk]');
    const codeInput = desk.locator('input[name=code]').first();
    await operator.locator('[data-scan-tools]').waitFor({state:'visible'});
    for (const width of [375,768,1280]) {
      await operator.setViewportSize({width,height:800});
      assert.equal(await desk.evaluate((node)=>node.scrollWidth<=node.clientWidth+1),true);
    }
    if (await operator.evaluate(()=>document.fullscreenEnabled)) {
      await operator.locator('[data-scan-fullscreen]').click();
      await operator.waitForFunction(()=>document.fullscreenElement?.hasAttribute('data-scan-desk') && document.querySelector('[data-scan-fullscreen]')?.getAttribute('aria-pressed')==='true');
      assert.equal(await operator.locator('[data-scan-fullscreen]').getAttribute('aria-pressed'),'true');
    }
    assert.equal(await operator.locator('[data-scan-sound]').isChecked(),false);
    await operator.locator('[data-scan-sound]').check();
    await operator.locator('[data-scan-suffix]').selectOption('Tab');
    await codeInput.fill('incomplet');
    await codeInput.press('Tab');
    assert.equal(await codeInput.inputValue(),'incomplet');
    let requests = 0;
    operator.on('request',(request)=>{if(request.method()==='POST' && new URL(request.url()).pathname==='/scan') requests++;});
    await codeInput.fill(code);
    await codeInput.press('Tab');
    await operator.locator('[data-scan-verdict="ok"]').waitFor({state:'visible'}).catch(async (error:unknown)=>{throw new Error('Verdict absent; requêtes='+requests+'; retour='+await operator.locator('[data-scan-feedback]').innerText(),{cause:error});});
    assert.equal(await codeInput.inputValue(),'');
    assert.equal(await codeInput.evaluate((node)=>node===node.ownerDocument.activeElement),true);
    assert.equal(await operator.locator('html').getAttribute('data-test-tone'),'660');
    assert.equal(requests,1);
    await operator.locator('[data-scan-suffix]').selectOption('Enter');
    await codeInput.fill('invalide');
    await codeInput.press('Enter');
    await operator.locator('[data-scan-verdict="denied"]').waitFor({state:'visible'});
    assert.equal(await operator.locator('html').getAttribute('data-test-tone'),'260');
    assert.equal(requests,2);
    await operator.locator('[data-scan-sound]').uncheck();
    await codeInput.fill(code);
    // Two submit events in the same turn must produce only one request.
    await codeInput.evaluate((node)=>{
      const form=(node as HTMLInputElement).form!;
      form.requestSubmit();
      form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
    });
    await operator.locator('[data-scan-verdict="ok"]').waitFor({state:'visible'});
    assert.equal(requests,3);
    assert.equal(await operator.locator('html').getAttribute('data-test-tone'),'260');
    // A response not confirmed by the server must clear a previous positive result,
    // never replay automatically and leave the operator ready to retry manually.
    const staleHtml=await operator.content();
    const scanUrl='**/scan?lang=ar';
    const feedback=operator.locator('[data-scan-feedback]');
    const beforeFailure=(await simpleAudit()).length;
    await operator.route(scanUrl,async(route)=>route.fulfill({status:503,contentType:'text/html',body:staleHtml}));
    await codeInput.fill(code);
    await codeInput.press('Enter');
    await operator.waitForFunction(()=>document.querySelector('[data-scan-feedback]')?.textContent?.includes('لم يؤكد التحقق'));
    assert.equal(await operator.locator('[data-scan-verdict]').count(),0);
    assert.equal(await codeInput.inputValue(),'');
    assert.equal(await codeInput.evaluate((node)=>node===node.ownerDocument.activeElement),true);
    await operator.unroute(scanUrl);
    await operator.route(scanUrl,async(route)=>route.abort('failed'));
    await codeInput.fill(code);
    await codeInput.press('Enter');
    await operator.waitForFunction(()=>document.querySelector('[data-scan-feedback]')?.textContent?.includes('النتيجة غير مؤكدة'));
    assert.equal(await operator.locator('[data-scan-verdict]').count(),0);
    assert.equal(await codeInput.inputValue(),'');
    assert.equal(await codeInput.isEnabled(),true);
    assert.equal(await codeInput.evaluate((node)=>node===node.ownerDocument.activeElement),true);
    assert.equal(requests,5);
    assert.equal((await simpleAudit()).length,beforeFailure);
    assert.match(await feedback.getAttribute('role')??'',/^status$/);
    await operator.unroute(scanUrl);
    await codeInput.fill(code);
    await codeInput.press('Enter');
    await operator.locator('[data-scan-verdict="ok"]').waitFor({state:'visible'});
    assert.equal(requests,6);
    assert.equal((await simpleAudit()).length,beforeFailure+1);
    if (await operator.evaluate(()=>document.fullscreenElement!==null)) await operator.locator('[data-scan-fullscreen]').click();
    await operator.setViewportSize({width:375,height:800});
    for (const lang of ['fr','ar']) {
      await operator.goto(config.origin+'/scan?lang='+lang);
      const scanReport=await new AxeBuilder({page:operator}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
      assert.deepEqual(scanReport.violations.map((item)=>item.id),[],'A11Y scan '+lang);
      const skip=operator.locator('a[href="#main"]');
      await skip.focus(); await operator.keyboard.press('Enter');
      assert.equal(await operator.evaluate(()=>document.activeElement?.id),'main');
      assert.equal(await operator.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    }

    await operatorContext.close();
  } finally { await browser.close(); }

  assert.equal((await post(templateRoute,clerk.cookie,{subtitleFr:'',subtitleAr:'',layout:'classic',showLogo:'yes',showPhoto:'yes'})).statusCode,200);
  assert.match((await get('/cards/show/'+original+'?lang=fr',member.cookie)).body,/class="print-photo"/);
  const command = {action:'point.add',label:'Entrée fictive',zone:'Gymnase',starts:'00:00',ends:'23:59',scope:'members'};
  const point = await post(advanced,clerk.cookie,command);
  const statistics = '/api/v1/cards/statistics';
  const reportPage = '/cards/pro/statistics';
  assert.equal((await get(statistics,unknown.cookie)).statusCode,403);
  assert.equal((await get(statistics,verifier.cookie)).statusCode,403);
  assert.equal((await get(statistics,clerk.cookie)).statusCode,pro ? 200 : 409);
  assert.equal((await get(reportPage,clerk.cookie)).statusCode,pro ? 200 : 409);
  assert.equal(point.statusCode,pro ? 200 : 409,point.body);
  const equipmentRoute='/api/v1/cards/equipment';
  const equipmentInput={action:'create',label:'Lecteur fictif',profile:'hid-generic',connection:'usb',suffix:'enter'};
  assert.equal((await get(equipmentRoute,unknown.cookie)).statusCode,403);
  assert.equal((await post(equipmentRoute,reactivated.cookie,equipmentInput)).statusCode,pro?403:409);
  assert.equal((await get(equipmentRoute,clerk.cookie)).statusCode,pro?200:409);
  if(!pro) assert.equal((await post(equipmentRoute,clerk.cookie,equipmentInput)).statusCode,409);
  if (pro) {
    const activity = '/api/v1/activities/commands';
    const section = (await post(activity,clerk.cookie,{action:'section.create',label:'Section de recette',reference:'RECETTE'})).json().id;
    const group = (await post(activity,clerk.cookie,{action:'group.create',sectionId:section,label:'Groupe',season:'Recette',reference:'RECETTE'})).json().id;
    const assignment = await post(activity,clerk.cookie,{action:'assignment.start',groupId:group,personId:member.personId,role:'member',reference:'RECETTE'});
    assert.equal(assignment.statusCode,200,assignment.body);
    await pool.execute('UPDATE activity_assignment SET starts_at=UTC_TIMESTAMP(3)-INTERVAL 2 HOUR WHERE id=?',[assignment.json().id]);
    const session = (await post(activity,clerk.cookie,{action:'session.plan',groupId:group,place:'Salle',reference:'RECETTE',
      startsAt:new Date(Date.now()-60_000).toISOString(),endsAt:new Date(Date.now()+3600_000).toISOString()})).json().id;
    const scan = {action:'scan-session',target:session,code};
    assert.equal((await post(advanced,unknown.cookie,scan)).statusCode,403);
    assert.equal((await scanned(reactivated.cookie,'session',session)).statusCode,403);
    assert.equal((await post(scannerAdmin,verifier.cookie,{action:'scope.add',account:reactivated.id,kind:'session',target:session})).statusCode,403);
    const timedScope = (dates:Record<string,string>) => post(scannerAdmin,clerk.cookie,{action:'scope.add',account:reactivated.id,kind:'session',target:session,...dates});
    assert.equal((await timedScope({startsAt:future,endsAt:past})).statusCode,422);
    assert.equal((await timedScope({startsAt:future})).statusCode,200);
    assert.equal((await scanned(reactivated.cookie,'session',session)).statusCode,403);
    assert.ok(!(await get('/scan',reactivated.cookie)).body.includes('session:'+session));
    assert.equal((await timedScope({endsAt:past})).statusCode,200);
    assert.equal((await scanned(reactivated.cookie,'session',session)).statusCode,403);
    assert.equal((await timedScope({startsAt:past,endsAt:future})).statusCode,200);
    assert.ok((await get('/scan',reactivated.cookie)).body.includes('session:'+session));
    assert.equal((await period(reactivated.id,{endsAt:past})).statusCode,200);
    assert.equal((await scanned(reactivated.cookie,'session',session)).statusCode,403);
    assert.equal((await period(reactivated.id)).statusCode,200);
    const [unrecorded] = await pool.execute<RowDataPacket[]>('SELECT * FROM activity_attendance WHERE session_id=?',[session]);
    assert.equal(unrecorded.length,0);
    assert.equal((await scanned(reactivated.cookie,'session',session)).statusCode,200);
    assert.equal((await scanned(reactivated.cookie,'session',session)).json().alreadyRecorded,true);
    assert.equal((await scanned(reactivated.cookie,'session',randomUUID())).statusCode,403);
    assert.equal((await post(advanced,reactivated.cookie,scan)).statusCode,403);
    assert.equal((await post(activity,reactivated.cookie,{action:'attendance.record',sessionId:session,entries:[{personId:member.personId,status:'excused'}]})).statusCode,403);
    const recorded = await pool.execute<(RowDataPacket & {account_id:string})[]>('SELECT account_id FROM activity_attendance WHERE session_id=? AND person_id=?',[session,member.personId]);
    assert.equal(recorded[0][0]?.account_id,reactivated.id);
    assert.equal((await post(advanced,clerk.cookie,scan)).statusCode,200);
    assert.equal((await post(advanced,clerk.cookie,scan)).json().alreadyRecorded,true);
    const repeatedHtml = await post('/cards/pro?lang=ar',clerk.cookie,scan);
    assert.equal(repeatedHtml.statusCode,200,repeatedHtml.body);
    assert.match(repeatedHtml.body,/<details open>/);
    assert.ok(repeatedHtml.body.includes('value="' + session + '" selected'));
    assert.match(repeatedHtml.body,/name="code"[^>]*autofocus/);
    assert.ok(!repeatedHtml.body.includes(code));
    const manual = {action:'attendance.record',sessionId:session,entries:[{personId:member.personId,status:'excused'}]};
    assert.equal((await post(activity,clerk.cookie,manual)).statusCode,200);
    assert.equal((await post(advanced,clerk.cookie,scan)).json().alreadyRecorded,true);
    const [[attendance]] = await pool.execute<(RowDataPacket & {status:string})[]>(
      'SELECT status FROM activity_attendance WHERE session_id=? AND person_id=?',[session,member.personId]);
    assert.equal(attendance?.status,'excused');
    assert.equal((await scanned(reactivated.cookie,'session',session)).json().alreadyRecorded,true);
    assert.equal((await scope(reactivated.id,'session',session,'scope.remove')).statusCode,200);
    assert.equal((await scanned(reactivated.cookie,'session',session)).statusCode,403);
    const pointId = point.json().id;
    assert.equal((await post(equipmentRoute,verifier.cookie,equipmentInput)).statusCode,403);
    assert.equal((await post(equipmentRoute,clerk.cookie,{...equipmentInput,point:randomUUID()})).statusCode,404);
    assert.equal((await post(equipmentRoute,clerk.cookie,{...equipmentInput,profile:'camera-generic'})).statusCode,422);
    const registered=await post(equipmentRoute,clerk.cookie,{...equipmentInput,point:pointId});
    assert.equal(registered.statusCode,200,registered.body);
    const equipmentId=registered.json().id;
    const catalogue=(await get(equipmentRoute,clerk.cookie)).json();
    assert.equal(catalogue.catalogueVersion,1);
    assert.equal(catalogue.catalogue['mac-tech-mt-lbc4500'].physical,'not-tested');
    assert.equal(catalogue.catalogue['mac-tech-mt-lbc4500'].protocol,'unverified');
    const equipmentPage=await get('/cards/equipment?lang=ar',clerk.cookie);
    assert.equal(equipmentPage.statusCode,200,equipmentPage.body);
    assert.match(equipmentPage.body,/dir="rtl"/);
    assert.match(equipmentPage.body,/MT-LBC4500/);
    assert.match(equipmentPage.body,/الجهاز غير مؤهل/);
    const testPng=await get('/cards/equipment/diagnostic.png',clerk.cookie);
    assert.equal(testPng.statusCode,200);
    const diagnostic=await codeOf(testPng.rawPayload);
    assert.equal(diagnostic,'NASSIJ-DIAG-V1');
    assert.equal((await get('/cards/equipment/diagnostic.png',reactivated.cookie)).statusCode,403);
    const [decisionBefore]=await pool.execute<RowDataPacket[]>('SELECT id FROM card_access_decision');
    assert.equal((await post(equipmentRoute,clerk.cookie,{action:'diagnose',equipment:equipmentId,code})).json().accepted,false);
    assert.equal((await post(equipmentRoute,clerk.cookie,{action:'diagnose',equipment:equipmentId,code:diagnostic})).json().accepted,true);
    const [decisionAfter]=await pool.execute<RowDataPacket[]>('SELECT id FROM card_access_decision');
    assert.equal(decisionAfter.length,decisionBefore.length);
    const readEquipment=async()=>(await get(equipmentRoute+'?q='+equipmentId,clerk.cookie)).json().equipment[0];
    assert.equal((await readEquipment()).diagnostic_ok,1);
    assert.equal((await post(equipmentRoute,clerk.cookie,{...equipmentInput,action:'update',equipment:equipmentId,connection:'bluetooth',suffix:'tab'})).statusCode,200);
    assert.equal((await readEquipment()).diagnostic_at,null);
    assert.equal((await readEquipment()).point_id,null);
    assert.equal((await post(equipmentRoute,clerk.cookie,{action:'revoke',equipment:equipmentId})).statusCode,200);
    assert.ok((await readEquipment()).revoked_at);
    assert.equal((await post(equipmentRoute,clerk.cookie,{action:'diagnose',equipment:equipmentId,code:diagnostic})).statusCode,404);
    const terminal = await post(advanced,clerk.cookie,{action:'terminal.add',point:pointId,label:'Tablette fictive'});
    assert.equal(terminal.statusCode,200,terminal.body);
    const {id,secret} = terminal.json();
    const diagnoseTerminal=(token:string,at=new Date().toISOString())=>app.inject({method:'POST',url:'/api/v1/cards/reader/diagnostic',
      headers:{authorization:'Bearer '+token},payload:{at}});
    assert.equal((await diagnoseTerminal('A'.repeat(43))).statusCode,403);
    assert.equal((await diagnoseTerminal(secret,past)).statusCode,422);
    const diagnosticResult=await diagnoseTerminal(secret);
    assert.equal(diagnosticResult.statusCode,200,diagnosticResult.body);
    assert.deepEqual(diagnosticResult.json(),{diagnostic:true,protocol:'nassij-reader-v1',allowed:false});
    const terminalData=(await get(equipmentRoute+'?q='+id,clerk.cookie)).json().terminals[0];
    assert.ok(terminalData.diagnostic_at);
    assert.ok(!JSON.stringify(terminalData).includes(secret));
    const requestId = randomUUID();
    const reader = (token: string, presented: string, request = requestId) => app.inject({method:'POST',
      url:'/api/v1/cards/reader',headers:{authorization:'Bearer '+token},payload:{requestId:request,at:new Date().toISOString(),code:presented}});
    assert.equal((await reader('A'.repeat(43),code)).statusCode,403);
    // Adapt the fixture window to the clock so the minute before midnight also tests authorization deterministically.
    const [[serverTime]] = await pool.execute<RowDataPacket[]>("SELECT TIME(UTC_TIMESTAMP()+INTERVAL 1 HOUR) AS local_time");
    if (String(serverTime!.local_time).startsWith('23:59')) {
      await pool.execute("UPDATE card_access_point SET ends_at='24:00:00' WHERE id=?",[pointId]);
    }
    const admitted = await reader(secret,code);
    assert.equal(admitted.statusCode,200,admitted.body);
    assert.equal(admitted.json().allowed,true,admitted.body);
    const repeated = await reader(secret,code);
    assert.equal(repeated.json().allowed,false);
    assert.equal(repeated.json().replayed,true);
    assert.equal((await reader(secret,'different')).statusCode,409);
    const refused = await reader(secret,'invalid-code',randomUUID());
    assert.equal(refused.statusCode,200,refused.body);
    assert.equal(refused.json().allowed,false);
    // Even if a purge is pending, old decisions must not enter the report.
    await pool.execute(`INSERT INTO card_access_decision (id,point_id,request_id,allowed,reason,occurred_at)
      VALUES (?,?,?,0,'invalid-card',UTC_TIMESTAMP(3)-INTERVAL 3651 DAY)`,[randomUUID(),pointId,randomUUID()]);
    const filtered = await get(statistics+'?days=7&point='+pointId,clerk.cookie);
    assert.equal(filtered.statusCode,200,filtered.body);
    assert.equal(filtered.headers['cache-control'],'no-store');
    const stats = filtered.json();
    assert.deepEqual(stats.total,{allowed:1,refused:1});
    assert.deepEqual(stats.reasons,[{reason:'invalid-card',count:1}]);
    assert.equal(stats.hourly.reduce((sum: number,row: {allowed:number})=>sum+row.allowed,0),1);
    assert.equal(stats.daily.reduce((sum: number,row: {refused:number})=>sum+row.refused,0),1);
    assert.doesNotMatch(filtered.body,/carte-membre|input_digest|manual_reference|person_id/);
    assert.deepEqual((await get(statistics+'?point='+pointId+'&zone=Inconnue',clerk.cookie)).json().total,{allowed:0,refused:0});
    assert.equal((await get(statistics+'?days=999',clerk.cookie)).statusCode,422);
    assert.equal((await get(statistics+'?point='+randomUUID(),clerk.cookie)).statusCode,404);
    const page = await get(reportPage+'?lang=ar&point='+pointId,clerk.cookie);
    assert.equal(page.statusCode,200,page.body);
    assert.match(page.body,/dir="rtl"/);
    assert.match(page.body,/أسباب الرفض/);
    // A dedicated scanner may operate only the explicitly assigned access point and event.
    assert.equal((await scanned(reactivated.cookie,'access',pointId)).statusCode,403);
    assert.equal((await scope(reactivated.id,'access',pointId)).statusCode,200);
    for(const invalid of [minorCard,revokedCard,expiredCopy,endedCard]){
      const result=await scanned(reactivated.cookie,'access',pointId,invalid.code);
      assert.equal(result.statusCode,200,result.body);
      assert.equal(result.json().allowed,false);
    }
    const accessScan = await scanned(reactivated.cookie,'access',pointId);
    assert.equal(accessScan.statusCode,200,accessScan.body);
    assert.equal(accessScan.json().allowed,true);
    assert.equal((await post(advanced,reactivated.cookie,{action:'access.manual',point:pointId,person:member.personId,reference:'interdit'})).statusCode,403);
    const scopedPage = await get('/scan?lang=ar',reactivated.cookie);
    assert.match(scopedPage.body,/dir="rtl"/);
    assert.ok(scopedPage.body.includes('access:'+pointId));
    const scanHtml = await post('/scan/advanced?lang=ar',reactivated.cookie,{scope:'access:'+pointId,code});
    assert.equal(scanHtml.statusCode,200,scanHtml.body);
    assert.ok(scanHtml.body.includes('value="access:'+pointId+'" selected'));
    assert.match(scanHtml.body,/name="code"[^>]*autofocus/);
    assert.ok(!scanHtml.body.includes(code));
    // Another family member's unpaid contribution is legitimate accounting data,
    // not a reason to block this person's access or an otherwise free event.
    await pool.execute("UPDATE card_access_point SET ends_at='24:00:00' WHERE id=?",[pointId]);
    const fees=membershipFees(app,pool,config);
    await fees.raise(minor.personId);
    const unrestricted=await scanned(reactivated.cookie,'access',pointId);
    assert.equal(unrestricted.json().allowed,true,unrestricted.body);
    const offer = await post(activity,clerk.cookie,{action:'offer.create',kind:'activity',titleFr:'Événement fictif',titleAr:'فعالية تجريبية',
      opensOn:civilToday(),closesOn:civilToday(new Date(Date.now()+86400000)),reference:'RECETTE'});
    assert.equal(offer.statusCode,200,offer.body);
    const offerId = offer.json().id;
    assert.equal((await post(activity,clerk.cookie,{action:'offer.publish',offerId,reference:'RECETTE'})).statusCode,200);
    assert.equal((await scope(reactivated.id,'event',offerId)).statusCode,200);
    assert.equal((await scanned(reactivated.cookie,'event',offerId)).statusCode,409);
    for(const invalid of [minorCard,revokedCard,expiredCopy,endedCard]){
      const result=await scanned(reactivated.cookie,'event',offerId,invalid.code);
      assert.equal(result.statusCode,409,result.body);
    }
    // A fictive confirmed registration; the registration engine is covered separately.
    const household = randomUUID();
    await pool.execute('INSERT INTO registration_household (id,token_digest,email) VALUES (?,?,?)',[household,randomBytes(32),'scan-evenement@example.invalid']);
    await pool.execute(`INSERT INTO registration_application (id,offer_id,household_id,state,applicant_name,birth_date,answers,person_id)
      VALUES (?,?,?,'confirmed','Membre fictif','1990-01-01','{}',?)`,[randomUUID(),offerId,household,member.personId]);
    assert.equal((await scanned(reactivated.cookie,'event',offerId)).json().allowed,true);
    assert.equal((await scanned(reactivated.cookie,'event',offerId)).json().reason,'already-entered');
    // A configured daily event shares one entry ledger across a card and e-ticket.
    const daily=await post(activity,clerk.cookie,{action:'offer.create',kind:'activity',titleFr:'Événement quotidien fictif',
      titleAr:'فعالية يومية افتراضية',opensOn:civilToday(),closesOn:civilToday(new Date(Date.now()+86400000)),reference:'RECETTE'});
    assert.equal(daily.statusCode,200,daily.body);
    const dailyOffer=daily.json().id,dailyApplication=randomUUID();
    const tickets='/api/v1/cards/tickets';
    const yesterday=civilToday(new Date(Date.now()-86400000));
    const tomorrow=civilToday(new Date(Date.now()+86400000));
    const dailyPolicy={action:'policy.set',offer:dailyOffer,startsOn:yesterday,endsOn:tomorrow,venueFr:'Salle fictive',
      venueAr:'قاعة افتراضية',formulaFr:'Journée',formulaAr:'يوم',entryMode:'daily',reference:'RECETTE'};
    assert.equal((await post(tickets,clerk.cookie,dailyPolicy)).statusCode,200);
    assert.equal((await post(activity,clerk.cookie,{action:'offer.publish',offerId:dailyOffer,reference:'RECETTE'})).statusCode,200);
    await pool.execute(`INSERT INTO registration_application (id,offer_id,household_id,state,applicant_name,birth_date,answers,person_id)
      VALUES (?,?,?,'confirmed','Membre fictif','1990-01-01','{}',?)`,[dailyApplication,dailyOffer,household,member.personId]);
    const issued=await post(tickets,clerk.cookie,{action:'issue',application:dailyApplication,reference:'RECETTE'});
    assert.equal(issued.statusCode,200,issued.body);
    const dailyCode=encodeTicket(config.identityKey,config.installationId,issued.json().id);
    assert.equal((await scanned(reactivated.cookie,'event',dailyOffer,dailyCode)).statusCode,403);
    assert.equal((await scope(reactivated.id,'event',dailyOffer)).statusCode,200);
    assert.equal((await scanned(reactivated.cookie,'access',pointId,dailyCode)).json().allowed,false);
    assert.equal((await scanned(reactivated.cookie,'event',dailyOffer,dailyCode)).json().allowed,true);
    assert.equal((await scanned(reactivated.cookie,'event',dailyOffer)).json().reason,'already-entered');
    // Simulate yesterday's recorded slot. Today's entry must be allowed once again.
    await pool.execute('UPDATE ticket_event_entry SET slot_key=?,entered_at=UTC_TIMESTAMP(3)-INTERVAL 1 DAY WHERE offer_id=?',[yesterday,dailyOffer]);
    assert.equal((await scanned(reactivated.cookie,'event',dailyOffer)).json().allowed,true);
    assert.equal((await scanned(reactivated.cookie,'event',dailyOffer,dailyCode)).json().reason,'already-entered');
    const [[count]]=await pool.execute<(RowDataPacket & {n:number})[]>('SELECT COUNT(*) AS n FROM ticket_event_entry WHERE offer_id=?',[dailyOffer]);
    assert.equal(Number(count?.n),2);
    assert.equal((await post(tickets,clerk.cookie,{...dailyPolicy,entryMode:'once'})).statusCode,409);
    // The same dedicated operator needs a separate explicit session scope.
    const eventGroup=(await post(activity,clerk.cookie,{action:'group.create',sectionId:section,label:'Programme événementiel',season:'Recette',reference:'RECETTE'})).json().id;
    const eventPlan=await post(activity,clerk.cookie,{action:'session.plan',groupId:eventGroup,place:'Salle événementielle distincte',reference:'RECETTE',
      startsAt:new Date(Date.now()-60_000).toISOString(),endsAt:new Date(Date.now()+3600_000).toISOString()});
    assert.equal(eventPlan.statusCode,200,eventPlan.body);
    const eventSession=eventPlan.json().id;
    assert.equal((await post(activity,clerk.cookie,{action:'session.offer',sessionId:eventSession,offerId:dailyOffer,reference:'RECETTE'})).statusCode,200);
    assert.equal((await scanned(reactivated.cookie,'session',eventSession,dailyCode)).statusCode,403);
    assert.equal((await scope(reactivated.id,'session',eventSession)).statusCode,200);
    const eventAttendance=await scanned(reactivated.cookie,'session',eventSession,dailyCode);
    assert.equal(eventAttendance.statusCode,200,eventAttendance.body);
    assert.equal((await scanned(reactivated.cookie,'session',eventSession)).json().alreadyRecorded,true);
    assert.equal((await scanned(reactivated.cookie,'session',eventSession,dailyCode)).json().alreadyRecorded,true);
    assert.equal((await post(activity,reactivated.cookie,{action:'attendance.record',sessionId:eventSession,entries:[{personId:member.personId,status:'absent'}]})).statusCode,403);
    assert.equal((await post(activity,clerk.cookie,{action:'session.offer',sessionId:eventSession,offerId:dailyOffer,reference:'RECETTE'})).statusCode,409);
    // Charged activity: even a historical confirmed file cannot bypass its own
    // expressly required, reconciled fee. Build the financial records through the real engine.
    const chargeable=await post(activity,clerk.cookie,{action:'offer.create',kind:'activity',titleFr:'Événement payant fictif',
      titleAr:'فعالية مدفوعة افتراضية',opensOn:civilToday(),closesOn:civilToday(new Date(Date.now()+86400000)),
      feeRequired:true,reference:'RECETTE'});
    assert.equal(chargeable.statusCode,200,chargeable.body);
    const paidOffer=chargeable.json().id;
    assert.equal((await post(tickets,clerk.cookie,{...dailyPolicy,offer:paidOffer,entryMode:'once'})).statusCode,200);
    assert.equal((await post(activity,clerk.cookie,{action:'offer.publish',offerId:paidOffer,reference:'RECETTE'})).statusCode,200);
    assert.equal((await scope(reactivated.id,'event',paidOffer)).statusCode,200);
    const paidHousehold=randomUUID(),paidApplication=randomUUID();
    await pool.execute('INSERT INTO registration_household (id,token_digest,email) VALUES (?,?,?)',[paidHousehold,randomBytes(32),'scan-payant@example.invalid']);
    await pool.execute(`INSERT INTO registration_application(id,offer_id,household_id,state,applicant_name,birth_date,answers,person_id,member_at_acceptance)
      VALUES (?,?,?,'accepted','Membre fictif','1990-01-01','{}',?,1)`,[paidApplication,paidOffer,paidHousehold,member.personId]);
    const ledger=async(code:string)=>{
      const [[row]]=await pool.execute<(RowDataPacket & {id:string})[]>('SELECT id FROM finance_account WHERE code=?',[code]);
      assert.ok(row);
      return row.id;
    };
    const due=await fees.command('record',{action:'application.invoice',applicationId:paidApplication,
      amount:'1500',dueOn:civilToday(),receivableAccountId:await ledger('4119'),revenueAccountId:await ledger('7009')});
    const [[amountState]]=await pool.execute<RowDataPacket[]>('SELECT amount_state FROM finance_receivable WHERE id=?',[due]);
    if(amountState!.amount_state==='pending') await fees.command('approve',{action:'receivable.approve-amount',receivableId:due,note:'Montant de recette'});
    // Explicit historical inconsistent-state fixture; normal confirmation is already
    // guarded by the registration engine. It must not be accepted by the scanner.
    await pool.execute("UPDATE registration_application SET state='confirmed' WHERE id=?",[paidApplication]);
    const feePoint=await post(advanced,clerk.cookie,{action:'point.add',label:'Entrée payante fictive',zone:'Recette',
      starts:'00:00',ends:'23:59',scope:'offer',target:paidOffer});
    assert.equal(feePoint.statusCode,200,feePoint.body);
    const feePointId=feePoint.json().id;
    await pool.execute("UPDATE card_access_point SET ends_at='24:00:00' WHERE id=?",[feePointId]);
    assert.equal((await scope(reactivated.id,'access',feePointId)).statusCode,200);
    const paidIssue=()=>post(tickets,clerk.cookie,{action:'issue',application:paidApplication,reference:'RECETTE'});
    assert.equal((await paidIssue()).statusCode,409);
    const paidGroup=(await post(activity,clerk.cookie,{action:'group.create',sectionId:section,label:'Programme payant',season:'Recette',reference:'RECETTE'})).json().id;
    const paidPlan=await post(activity,clerk.cookie,{action:'session.plan',groupId:paidGroup,place:'Salle payante distincte',reference:'RECETTE',
      startsAt:new Date(Date.now()-60_000).toISOString(),endsAt:new Date(Date.now()+3600_000).toISOString()});
    assert.equal(paidPlan.statusCode,200,paidPlan.body);
    const paidSession=paidPlan.json().id;
    assert.equal((await post(activity,clerk.cookie,{action:'session.offer',sessionId:paidSession,offerId:paidOffer,reference:'RECETTE'})).statusCode,200);
    assert.equal((await scope(reactivated.id,'session',paidSession)).statusCode,200);
    assert.equal((await scanned(reactivated.cookie,'session',paidSession)).statusCode,409);
    const paidAdmission=()=>scanned(reactivated.cookie,'event',paidOffer);
    const paidAccess=()=>scanned(reactivated.cookie,'access',feePointId);
    assert.equal((await paidAdmission()).statusCode,409);
    const refusedFee=await paidAccess();
    assert.equal(refusedFee.json().allowed,false,refusedFee.body);
    assert.equal(refusedFee.json().reason,'not-eligible');
    assert.doesNotMatch(refusedFee.body,/1500|PAYMENT|finance_receivable/);
    const paymentId=await fees.command('record',{action:'payment.declare',payer:'Payeur fictif',method:'transfer',
      externalReference:'RECETTE-CARTES-'+randomUUID(),receivedOn:civilToday(),bankAccountId:await ledger('5129'),
      allocations:[{receivableId:due,amount:'1500'}]});
    assert.equal((await paidAdmission()).statusCode,409);
    assert.equal((await paidAccess()).json().allowed,false);
    await fees.command('approve',{action:'payment.reconcile',paymentId});
    const paidTicket=await paidIssue();
    assert.equal(paidTicket.statusCode,200,paidTicket.body);
    const paidCode=encodeTicket(config.identityKey,config.installationId,paidTicket.json().id);
    assert.equal((await scanned(reactivated.cookie,'session',paidSession,paidCode)).statusCode,200);
    assert.equal((await scanned(reactivated.cookie,'session',paidSession)).json().alreadyRecorded,true);
    const admittedPaid=await paidAdmission();
    assert.equal(admittedPaid.json().allowed,true,admittedPaid.body);
    assert.equal((await paidAccess()).json().allowed,true);
    assert.equal((await scanned(reactivated.cookie,'event',paidOffer,paidCode)).json().reason,'already-entered');
    await fees.command('approve',{action:'payment.reverse',paymentId});
    assert.equal((await scanned(reactivated.cookie,'event',paidOffer,paidCode)).statusCode,409);
    assert.equal((await scanned(reactivated.cookie,'session',paidSession,paidCode)).statusCode,409);
    assert.equal((await scanned(reactivated.cookie,'session',paidSession)).statusCode,409);
    assert.equal((await paidAdmission()).statusCode,409);
    assert.equal((await paidAccess()).json().allowed,false);
    const manualFee=await post(advanced,clerk.cookie,{action:'access.manual',point:feePointId,person:member.personId,reference:'RECETTE'});
    assert.equal(manualFee.json().allowed,false,manualFee.body);
    assert.equal((await scanned(reactivated.cookie,'access',pointId)).json().allowed,true);
    assert.equal((await scanned(reactivated.cookie,'event',offerId)).json().reason,'already-entered');

    assert.equal((await post(scannerAdmin,clerk.cookie,{action:'identify',account:reactivated.id,enabled:'no'})).statusCode,200);
    assert.equal((await post(scanRoute,reactivated.cookie,{code})).statusCode,403);
    assert.equal((await post(scannerAdmin,clerk.cookie,{action:'identify',account:reactivated.id,enabled:'yes'})).statusCode,200);
    assert.equal((await scope(reactivated.id,'access',pointId,'scope.remove')).statusCode,200);
    assert.equal((await scanned(reactivated.cookie,'access',pointId)).statusCode,403);
    // Person/group/clock scopes must not fall back to a global membership check.
    const scopedAccess=async (scopeKind:'person'|'group',target:string)=>{
      const result=await post(advanced,clerk.cookie,{...command,scope:scopeKind,target});
      assert.equal(result.statusCode,200,result.body);
      const scopedId=result.json().id;
      await pool.execute("UPDATE card_access_point SET ends_at='24:00:00' WHERE id=?",[scopedId]);
      return (await post(advanced,clerk.cookie,{action:'access.scan',point:scopedId,code})).json();
    };
    assert.equal((await scopedAccess('person',member.personId)).allowed,true);
    assert.equal((await scopedAccess('person',unknown.personId)).allowed,false);
    assert.equal((await scopedAccess('group',group)).allowed,true);
    assert.equal((await scopedAccess('group',paidGroup)).allowed,false);
    const midnightNow=new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Algiers',hour:'2-digit',hourCycle:'h23'}).format();
    const hours=midnightNow==='00'?{starts:'12:00',ends:'12:01'}:{starts:'00:00',ends:'00:01'};
    const limited=await post(advanced,clerk.cookie,{...command,...hours});
    assert.equal(limited.statusCode,200,limited.body);
    const limitedScan={action:'access.scan',point:limited.json().id,code};
    assert.equal((await post(advanced,clerk.cookie,limitedScan)).json().reason,'outside-hours');
    assert.equal((await post(advanced,clerk.cookie,{action:'point.close',point:limited.json().id})).statusCode,200);
    assert.equal((await post(advanced,clerk.cookie,limitedScan)).json().reason,'point-closed');

    // Across a Pro licence expiry, all mutation APIs must refuse, including the
    // independent terminal credentials and dedicated scanner. Historical data
    // remains intact and the same credentials can resume after licence renewal.
    const [[validInstallation]]=await pool.execute<(RowDataPacket&{licence_token:string})[]>(
      'SELECT licence_token FROM installation WHERE singleton=1');
    assert.ok(validInstallation);
    const logCount=async()=>Number((await pool.query<RowDataPacket[]>('SELECT COUNT(*) AS n FROM card_access_decision'))[0][0]!.n);
    const logBefore=await logCount();
    await pool.execute('UPDATE installation SET licence_token=? WHERE singleton=1',[expired]);
    assert.equal((await reader(secret,code,randomUUID())).statusCode,409);
    assert.equal((await diagnoseTerminal(secret)).statusCode,409);
    assert.equal((await scanned(reactivated.cookie,'event',offerId)).statusCode,409);
    assert.equal((await scanned(reactivated.cookie,'session',paidSession,paidCode)).statusCode,409);
    assert.equal((await post(advanced,clerk.cookie,limitedScan)).statusCode,409);
    assert.equal((await post(equipmentRoute,clerk.cookie,equipmentInput)).statusCode,409);
    assert.equal((await paidIssue()).statusCode,409);
    assert.equal((await get('/cards/tickets/show/'+paidTicket.json().id,member.cookie)).statusCode,200);
    assert.equal(await logCount(),logBefore);
    await pool.execute('UPDATE installation SET licence_token=? WHERE singleton=1',[validInstallation.licence_token]);
    assert.equal((await reader(secret,code,randomUUID())).json().allowed,true);
    assert.equal((await post(advanced,clerk.cookie,{action:'terminal.revoke',terminal:id})).statusCode,200);
    assert.equal((await reader(secret,code,randomUUID())).statusCode,403);
    assert.equal((await diagnoseTerminal(secret)).statusCode,403);
  }
  assert.equal((await post(route,clerk.cookie,issue)).statusCode,200);
  const replacement = await list();
  assert.notEqual(replacement,original);
  assert.equal((await post(verify,verifier.cookie,{code})).json().state,'replaced');
  assert.equal((await get('/cards/show/'+original+'/qr.png',member.cookie)).statusCode,404);
  const latest = await codeOf((await get('/cards/show/'+replacement+'/qr.png',member.cookie)).rawPayload);
  // Retention reuses the recorded decision engine, without default duration or licence gating.
  const retention='/api/v1/cards/retention';
  const [registrationPolicies]=await pool.execute<RowDataPacket[]>("SELECT organisation_id,category,days,reference FROM document_retention WHERE category<>'member-card' ORDER BY organisation_id,category");
  const policy={action:'policy.set',days:10,reference:'RECETTE-POLITIQUE-FICTIVE'};
  const historical=async(days:number)=>{
    const id=randomUUID();
    await pool.execute(`INSERT INTO member_card(id,person_id,membership_id,issued_at,expires_on,state,ended_at)
      SELECT ?,person_id,membership_id,UTC_TIMESTAMP(3)-INTERVAL 60 DAY,
      DATE(UTC_TIMESTAMP())-INTERVAL 40 DAY,'revoked',DATE_SUB(UTC_TIMESTAMP(3),INTERVAL ? DAY)
      FROM member_card WHERE id=?`,[id,days,replacement]);
    return id;
  };
  const historicalId=await historical(30);
  const recentId=await historical(1);
  const afterExpiryId=await historical(30);
  const purge=(card:string, cookie=clerk.cookie)=>post(retention,cookie,{action:'purge',card,confirm:'yes',reference:'RECETTE-PURGE'});
  assert.equal((await get(retention,unknown.cookie)).statusCode,403);
  assert.equal((await get(retention,verifier.cookie)).statusCode,403);
  assert.equal((await get(retention,clerk.cookie)).json().policy,null);
  assert.equal((await purge(historicalId)).statusCode,409);
  assert.equal((await post(retention,verifier.cookie,policy)).statusCode,403);
  assert.equal((await post(retention,clerk.cookie,{...policy,days:0})).statusCode,422);
  assert.equal((await post(retention,clerk.cookie,policy)).statusCode,200);
  assert.equal((await purge(recentId)).statusCode,409);
  assert.equal((await purge(replacement)).statusCode,409);
  assert.equal((await post(retention,clerk.cookie,{action:'purge',card:historicalId,reference:'RECETTE'})).statusCode,422);
  assert.equal((await purge(historicalId,member.cookie)).statusCode,403);
  const modelRetention=await get('/cards/retention?lang=ar',clerk.cookie);
  assert.equal(modelRetention.statusCode,200,modelRetention.body);
  assert.match(modelRetention.body,/dir="rtl"/);
  assert.equal(modelRetention.headers['cache-control'],'no-store');
  const due=(await get(retention,clerk.cookie)).json();
  assert.equal(due.policy.days,10);
  assert.equal(due.cards.find((c:{id:string})=>c.id===historicalId).due,1);
  assert.equal(due.cards.find((c:{id:string})=>c.id===recentId).due,0);
  assert.ok(!due.cards.some((c:{id:string})=>c.id===replacement));
  assert.doesNotMatch(JSON.stringify(due),new RegExp(member.personId));
  if(pro){
    await pool.execute('UPDATE member_card SET ended_at=UTC_TIMESTAMP(3)-INTERVAL 30 DAY WHERE id=?',[original]);
    assert.equal((await get(retention,clerk.cookie)).json().cards.find((c:{id:string})=>c.id===original).held,1);
    assert.equal((await purge(original)).statusCode,409);
    const [[evidence]]=await pool.execute<RowDataPacket[]>('SELECT COUNT(*) AS n FROM card_event_admission WHERE card_id=?',[original]);
    assert.ok(Number(evidence!.n)>0);
  }
  const historicalCode=encodeCard(config.identityKey,config.installationId,historicalId);
  assert.equal((await post(verify,verifier.cookie,{code:historicalCode})).json().state,'revoked');
  assert.equal((await purge(historicalId)).statusCode,200);
  assert.equal((await post(verify,verifier.cookie,{code:historicalCode})).json().state,'invalid');
  assert.equal((await purge(historicalId)).statusCode,409);
  assert.equal((await get('/cards/show/'+historicalId,member.cookie)).statusCode,404);
  assert.equal((await post(retention,clerk.cookie,{action:'policy.clear',reference:'RECETTE-SUSPENSION'})).statusCode,200);
  assert.equal((await purge(afterExpiryId)).statusCode,409);
  // Setting/clearing this category leaves the registration retention categories unchanged.
  assert.deepEqual((await pool.execute<RowDataPacket[]>("SELECT organisation_id,category,days,reference FROM document_retention WHERE category<>'member-card' ORDER BY organisation_id,category"))[0],registrationPolicies);
  // An issued card expires at the end of its Algerian civil day, not at UTC midnight.
  const expiredMember=await user('carte-expiration-historique');
  const expiredMembership=randomUUID();
  await pool.execute('INSERT INTO identity_membership (id,person_id,effective_from,reference) VALUES (?,?,UTC_TIMESTAMP(3)-INTERVAL 60 DAY,?)',
    [expiredMembership,expiredMember.personId,'RECETTE-CARTES']);
  const expiredCard=randomUUID();
  await pool.execute(`INSERT INTO member_card(id,person_id,membership_id,issued_at,expires_on)
    VALUES (?,?,?,UTC_TIMESTAMP(3)-INTERVAL 60 DAY,DATE(UTC_TIMESTAMP()+INTERVAL 1 HOUR)-INTERVAL 1 DAY)`,
    [expiredCard,expiredMember.personId,expiredMembership]);
  const [[remaining]]=await pool.execute<RowDataPacket[]>('SELECT COUNT(*) AS n FROM member_card WHERE id IN (?,?)',[replacement,afterExpiryId]);
  assert.equal(Number(remaining!.n),2);
  const auditBeforeExpiry=(await simpleAudit()).length;
  await pool.execute('UPDATE installation SET licence_token=? WHERE singleton=1',[expired]);
  assert.equal((await post(verify,verifier.cookie,{code:latest})).statusCode,409);
  assert.equal((await post(scanRoute,reactivated.cookie,{code:latest})).statusCode,409);
  assert.equal((await post(templateRoute,clerk.cookie,templateInput)).statusCode,409);
  assert.equal((await get('/cards/template/preview',clerk.cookie)).statusCode,200);
  assert.equal((await simpleAudit()).length,auditBeforeExpiry);
  assert.equal((await post(scannerAdmin,clerk.cookie,{action:'revoke',account:reactivated.id})).statusCode,200);
  assert.equal((await post(scanRoute,reactivated.cookie,{code:latest})).statusCode,401);
  assert.equal((await get('/scan',reactivated.cookie)).statusCode,401);
  assert.equal((await get('/cards/show/'+replacement,member.cookie)).statusCode,200);
  const exportAfterExpiry=await post('/api/v1/identity/archive',archivist.cookie,{});
  assert.equal(exportAfterExpiry.statusCode,200,exportAfterExpiry.body);
  assert.equal(exportAfterExpiry.headers['cache-control'],'no-store');
  assert.ok(exportAfterExpiry.json().activities.member_card.some((c:{id:string})=>c.id===replacement));
  assert.ok(exportAfterExpiry.json().events.some((e:{action:string})=>e.action==='card.simple-verified'));
  assert.ok(!exportAfterExpiry.body.includes(latest));
  assert.equal((await post('/api/v1/identity/archive',unknown.cookie,{})).statusCode,403);
  assert.equal((await get(statistics,clerk.cookie)).statusCode,409);
  assert.equal((await post(retention,clerk.cookie,policy)).statusCode,200);
  assert.equal((await purge(afterExpiryId)).statusCode,200);
  assert.equal((await purge(expiredCard)).statusCode,409);
  await pool.execute('UPDATE member_card SET expires_on=DATE(UTC_TIMESTAMP()+INTERVAL 1 HOUR)-INTERVAL 20 DAY WHERE id=?',[expiredCard]);
  assert.equal((await purge(expiredCard)).statusCode,200);
  assert.equal((await purge(replacement)).statusCode,409);
  const [[kept]]=await pool.execute<RowDataPacket[]>('SELECT COUNT(*) AS n FROM member_card WHERE id=?',[replacement]);
  assert.equal(Number(kept!.n),1);
  const [[trace]]=await pool.execute<RowDataPacket[]>("SELECT COUNT(*) AS n FROM identity_event WHERE action='card.history-purged' AND subject_id IN (?,?)",[historicalId,afterExpiryId]);
  assert.equal(Number(trace!.n),2);
}
