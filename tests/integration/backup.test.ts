// Backup and restore of a database, without the database server's own tools. Fictitious data only.
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createConnection } from 'mysql2/promise';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { Secret } from 'otpauth';
import { confirmFactor, startFactor } from '../../apps/licence-server/src/account.ts';
import { loginCustomer, orderOffer, registerCustomer } from '../../apps/licence-server/src/register.ts';
import { backup, restore } from '../../packages/shared/src/backup.ts';
import { migrate, openDatabase, transaction } from '../../packages/shared/src/database.ts';
import type { AssociationConfig } from '../../apps/nassij/src/config.ts';
import { activationStore } from '../../apps/nassij/src/activate.ts';
import { ensureInstanceKey, readInstanceKey } from '../../apps/nassij/src/instance.ts';
import { saveCheckpoint, unpackCheckpoint, verifyCheckpoint } from '../../apps/nassij/src/update-checkpoint.ts';
import { cardFromToken, cardState } from '../../apps/nassij/src/cards/service.ts';
import { configuredEventEntry, eventPolicy, ticketFromToken, ticketState } from '../../apps/nassij/src/cards/tickets.ts';
import { encodeCard, encodeTicket } from '../../apps/nassij/src/cards/token.ts';
import sharp from 'sharp';
import { authenticator } from '../../packages/shared/src/totp.ts';

const migrations = new URL('../../apps/licence-server/migrations/', import.meta.url);
const passphrase = 'phrase fictive de sauvegarde';
const password = 'mot de passe fictif long';

test('sauvegarde chiffrée et restauration sur une base vide', { timeout: 120_000 }, async (t) => {
  const host = process.env.NASSIJ_TEST_DB_HOST ?? '127.0.0.1';
  const port = Number(process.env.NASSIJ_TEST_DB_PORT ?? 3306);
  const rootPassword = process.env.NASSIJ_TEST_DB_PASSWORD;
  assert.ok(rootPassword, 'NASSIJ_TEST_DB_PASSWORD is required for the dedicated test server');
  const admin = await createConnection({ host, port, user: process.env.NASSIJ_TEST_DB_USER ?? 'root', password: rootPassword });
  const cleanup: Array<() => Promise<unknown>> = [() => admin.end()];
  t.after(async () => {
    for (const step of cleanup.reverse()) await step();
  });
  const database = async (): Promise<Pool> => {
    const name = 'nassij_backup_' + randomBytes(5).toString('hex');
    const user = name.slice(7);
    const secret = randomBytes(24).toString('hex');
    await admin.query('CREATE DATABASE `' + name + '` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
    await admin.query(`CREATE USER '${user}'@'%' IDENTIFIED BY ?`, [secret]);
    await admin.query('GRANT ALL ON `' + name + "`.* TO '" + user + "'@'%'");
    const pool = openDatabase({ host, port, database: name, user, password: secret });
    cleanup.push(async () => {
      await pool.end();
      await admin.query('DROP DATABASE IF EXISTS `' + name + '`');
      await admin.query(`DROP USER IF EXISTS '${user}'@'%'`);
    });
    return pool;
  };
  const folder = await mkdtemp(join(tmpdir(), 'nassij-backup-test-'));
  cleanup.push(() => rm(folder, { recursive: true, force: true }));
  const file = join(folder, 'licences.nsb');
  const settings = { realm: 'licence' as const, migrations, passphrase, occupied: ['customer'] };

  const source = await database();
  await migrate(source, 'licence', migrations);
  const factorKey = randomBytes(32);
  const email = 'sauvegarde@example.invalid';
  const { id } = await registerCustomer(source,
    { organisationName: 'Association fictive — جمعية', officialNameFr: 'Association fictive', officialNameAr: 'جمعية تجريبية',
      registrationNumber: 'FICTIF-1', registrationAuthority: 'Autorité fictive', registrationScope: 'commune', registrationWilaya: 16, nature: 'association', email, password });
  const sale = { termsVersion: 'recette-1', offerUnqualified: false };
  await orderOffer(source, id, { offer: 'essentiel', acceptedTerms: 'recette-1' }, sale);
  const session = (await loginCustomer(source, { email, password }, { address: '192.0.2.1' })).token;
  const seed = Secret.fromBase32((await startFactor(source, factorKey, id, password)).secret);
  await confirmFactor(source, factorKey, id, authenticator(seed, email).generate(), session);

  const written = await backup(source, { ...settings, file });
  assert.ok(written.rows > 0);
  assert.equal((await stat(file)).mode & 0o777, 0o600);
  const sealed = await readFile(file);
  assert.ok(!sealed.includes(email) && !sealed.includes('Association fictive'), 'rien en clair');
  await assert.rejects(backup(source, { ...settings, file }), /ALREADY_EXISTS/);
  await assert.rejects(backup(source, { ...settings, file: join(folder, 'other'), passphrase: 'courte' }), /PASSPHRASE_TOO_SHORT/);

  const target = await database();
  await assert.rejects(restore(target, { ...settings, file, passphrase: passphrase + ' fausse' }), /BACKUP_UNREADABLE/);
  const altered = Buffer.from(sealed);
  altered[altered.length - 30]! ^= 1;
  await writeFile(join(folder, 'altered'), altered);
  await assert.rejects(restore(target, { ...settings, file: join(folder, 'altered') }), /BACKUP_UNREADABLE/);
  await assert.rejects(restore(target, { ...settings, realm: 'nassij', file }), /BACKUP_MISMATCH/);

  await restore(target, { ...settings, file });
  const dump = async (pool: Pool, table: string) =>
    (await pool.query<RowDataPacket[]>('SELECT * FROM `' + table + '` ORDER BY 1,2'))[0];
  for (const table of ['customer', 'title', 'title_version', 'purchase_order', 'commerce_event', 'customer_recovery_code',
    'schema_migration']) {
    assert.deepEqual(await dump(target, table), await dump(source, table), table);
  }
  // Open sessions do not come back; the account and its second factor work as before.
  assert.deepEqual(await dump(target, 'customer_session'), []);
  await target.execute('UPDATE customer SET last_step=NULL');
  assert.ok((await loginCustomer(target, { email, password, code: authenticator(seed, email).generate() },
    { address: '192.0.2.1' }, factorKey)).token);

  // A database in use is never overwritten.
  await assert.rejects(restore(target, { ...settings, file }), /TARGET_NOT_EMPTY/);
});

test('ED-005/024/025/053 — sauvegarde chiffrée et restauration NASSIJ : fichiers privés, cartes et billets', { timeout: 120_000 }, async (t) => {
  const host = process.env.NASSIJ_TEST_DB_HOST ?? '127.0.0.1';
  const port = Number(process.env.NASSIJ_TEST_DB_PORT ?? 3306);
  const rootPassword = process.env.NASSIJ_TEST_DB_PASSWORD;
  assert.ok(rootPassword, 'NASSIJ_TEST_DB_PASSWORD is required for the dedicated test server');
  const nassijMigrations = new URL('../../apps/nassij/migrations/', import.meta.url);
  const admin = await createConnection({ host, port, user: process.env.NASSIJ_TEST_DB_USER ?? 'root', password: rootPassword });
  const cleanup: Array<() => Promise<unknown>> = [() => admin.end()];
  t.after(async () => {
    for (const step of cleanup.reverse()) await step();
  });
  const database = async (): Promise<Pool> => {
    const name = 'nassij_appbak_' + randomBytes(5).toString('hex');
    const user = name.slice(7);
    const secret = randomBytes(24).toString('hex');
    await admin.query('CREATE DATABASE `' + name + '` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
    await admin.query(`CREATE USER '${user}'@'%' IDENTIFIED BY ?`, [secret]);
    await admin.query('GRANT ALL ON `' + name + "`.* TO '" + user + "'@'%'");
    const pool = openDatabase({ host, port, database: name, user, password: secret });
    cleanup.push(async () => {
      await pool.end();
      await admin.query('DROP DATABASE IF EXISTS `' + name + '`');
      await admin.query(`DROP USER IF EXISTS '${user}'@'%'`);
    });
    return pool;
  };
  const folder = await mkdtemp(join(tmpdir(), 'nassij-app-backup-'));
  cleanup.push(() => rm(folder, { recursive: true, force: true }));
  const file = join(folder, 'nassij.nsb');
  const settings = { realm: 'nassij' as const, migrations: nassijMigrations, passphrase, occupied: ['installation'] };

  const source = await database();
  await migrate(source, 'nassij', nassijMigrations);
  const { seedRecetteProfiles } = await import('../../apps/nassij/src/recette-profiles.ts');
  await seedRecetteProfiles(source, 'recette');
  const installId = '00000000-0000-4000-8000-000000000001';
  const licenceId = '00000000-0000-4000-8000-000000000010';
  const orgId = '00000000-0000-4000-8000-000000000002';
  const accountId = '00000000-0000-4000-8000-000000000003';
  const docId = '00000000-0000-4000-8000-000000000004';
  const fileId = '00000000-0000-4000-8000-000000000005';
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
  await source.execute(
    `INSERT INTO installation (singleton,id,mode,licence_id,licence_token,installed_at)
     VALUES (1,?,'recette',?,'token-fictif',UTC_TIMESTAMP(3))`, [installId, licenceId]);
  await source.execute("INSERT INTO licence_history (id,installation_id,action) VALUES (?,?,'activated')", [licenceId, installId]);
  await source.execute(
    `INSERT INTO organisation (id,installation_id,profile_code,profile_version,statutory_object,object_category,territory)
     VALUES (?,?,'association-commune',2,'Objet fictif','culture','commune')`, [orgId, installId]);
  await source.execute(
    `INSERT INTO account (id,installation_id,display_name,email,password_hash,role,enabled)
     VALUES (?,?,'Archive Test','archive@example.invalid','hash','technical-admin',1)`, [accountId, installId]);
  await source.execute(
    `INSERT INTO archive_document (id,organisation_id,kind,title,location,reference,account_id)
     VALUES (?,?,'statutes','Statuts fictifs','Coffre A','PV-01',?)`, [docId, orgId, accountId]);
  await source.execute(
    `INSERT INTO archive_file (id,organisation_id,document_id,mime,size,sha256,content,account_id)
     VALUES (?,?,?,'application/pdf',?,REPEAT('b',64),?,?)`, [fileId, orgId, docId, pdf.length, pdf, accountId]);

  // ED-024/025/053: fictive snapshots of active/replaced/revoked titles, readers,
  // operator scopes, and both attendance and entry ledgers. Keep the instance key
  // separately, as the deployment procedure requires; it must not enter the DB.
  const [member,external,membership,card,oldCard,ticket,oldTicket,offer,application,
    household,section,group,session,point,terminal,reader,scanner] = Array.from({length:17},()=>randomUUID()) as [string,string,string,string,string,string,string,string,string,string,string,string,string,string,string,string,string];
  const localKey=randomBytes(32), readerSecret=randomBytes(32).toString('base64url');
  const config: AssociationConfig={mode:'recette',origin:'https://recette.example.invalid',installationId:installId,
    setupSecret:'fictif',privateStorage:folder,keys:new Map(),identityKey:localKey};
  const code=encodeCard(localKey,installId,card),ticketCode=encodeTicket(localKey,installId,ticket);
  const oldCode=encodeCard(localKey,installId,oldCard),oldTicketCode=encodeTicket(localKey,installId,oldTicket);
  await source.execute('INSERT INTO administrative_identity (organisation_id,legal_name,seat,registration_ref) VALUES (?,?,?,?)',
    [orgId,'Association de sauvegarde fictive','Siège fictif','RECETTE']);
  await source.execute('INSERT INTO identity_person (id,organisation_id,name) VALUES (?,?,?),(?,?,?)',
    [member,orgId,'Adhérent de sauvegarde',external,orgId,'Participant externe fictif']);
  await source.execute('INSERT INTO identity_membership (id,person_id,effective_from,reference) VALUES (?,?,UTC_TIMESTAMP(3),?)',
    [membership,member,'RECETTE']);
  const photo=await sharp({create:{width:64,height:64,channels:3,background:'#415467'}}).webp().toBuffer();
  await source.execute('INSERT INTO member_card_photo (person_id,approved,version_id,decision) VALUES (?,?,?,?)',
    [member,photo,randomUUID(),'approved']);
  await source.execute(`INSERT INTO member_card (id,person_id,membership_id,expires_on,state,ended_at) VALUES
    (?,?,?,'2099-12-31','issued',NULL),(?,?,?,'2099-12-31','replaced',UTC_TIMESTAMP(3))`,
    [card,member,membership,oldCard,member,membership]);
  await source.execute("INSERT INTO card_print_template (organisation_id,version,subtitle_fr,subtitle_ar,layout,updated_by) VALUES (?,2,?,?, 'compact',?)",
    [orgId,'Carte fictive','بطاقة افتراضية',accountId]);
  await source.execute('INSERT INTO activity_section (id,organisation_id,label,reference) VALUES (?,?,?,?)',[section,orgId,'Section fictive','RECETTE']);
  await source.execute('INSERT INTO activity_group (id,section_id,label,season,reference) VALUES (?,?,?,?,?)',[group,section,'Groupe fictif','RECETTE','RECETTE']);
  await source.execute(`INSERT INTO activity_offer (id,organisation_id,kind,title_fr,title_ar,opens_on,closes_on,members_only,fee_required,fields,documents,state,reference)
    VALUES (?,?,'activity','Stage fictif','تدريب افتراضي','2020-01-01','2099-12-31',0,0,'[]','[]','published','RECETTE')`,[offer,orgId]);
  await source.execute('INSERT INTO registration_household (id,token_digest,email) VALUES (?,?,?)',[household,randomBytes(32),'billet@example.invalid']);
  await source.execute(`INSERT INTO registration_application (id,offer_id,household_id,state,applicant_name,birth_date,answers,person_id,member_at_acceptance)
    VALUES (?,?,?,'confirmed','Participant externe fictif','1990-01-01','{}',?,0)`,[application,offer,household,external]);
  await source.execute(`INSERT INTO ticket_policy (offer_id,starts_on,ends_on,venue_fr,venue_ar,formula_fr,formula_ar,reference,account_id)
    VALUES (?,'2020-01-01','2099-12-31','Salle fictive','قاعة افتراضية','Stage','تدريب','RECETTE',?)`,[offer,accountId]);
  await source.execute(`INSERT INTO activity_ticket (id,application_id,reference,account_id,revoked_at) VALUES
    (?,?,'RECETTE',?,NULL),(?,?,'RECETTE',?,UTC_TIMESTAMP(3))`,[ticket,application,accountId,oldTicket,application,accountId]);
  await source.execute(`INSERT INTO activity_session (id,group_id,starts_at,ends_at,place,reference)
    VALUES (?,?,UTC_TIMESTAMP(3)-INTERVAL 1 HOUR,UTC_TIMESTAMP(3)+INTERVAL 1 HOUR,'Salle fictive','RECETTE')`,[session,group]);
  await source.execute('INSERT INTO activity_session_offer (session_id,offer_id,reference,account_id) VALUES (?,?,?,?)',
    [session,offer,'RECETTE',accountId]);
  await source.execute("INSERT INTO activity_attendance (session_id,person_id,status,account_id) VALUES (?,?,'present',?)",[session,external,accountId]);
  await source.execute(`INSERT INTO card_event_admission (offer_id,person_id,card_id,account_id) VALUES (?,?,?,?)`,[offer,member,card,accountId]);
  await source.execute(`INSERT INTO ticket_event_entry (offer_id,person_id,slot_key,ticket_id,account_id) VALUES (?,?,'once',?,?)`,
    [offer,external,oldTicket,accountId]);
  await source.execute(`INSERT INTO card_access_point (id,organisation_id,label,zone,starts_at,ends_at)
    VALUES (?,?,'Point fictif','Salle fictive','00:00','23:59')`,[point,orgId]);
  await source.execute('INSERT INTO card_access_terminal (id,point_id,label,token_digest) VALUES (?,?,?,?)',
    [terminal,point,'Terminal fictif',createHash('sha256').update(readerSecret).digest()]);
  await source.execute(`INSERT INTO card_reader_equipment (id,organisation_id,label,profile_code,catalogue_version,connection_kind,keyboard_suffix,point_id,diagnostic_ok)
    VALUES (?,?,'Lecteur fictif','hid-generic',1,'usb','enter',?,1)`,[reader,orgId,point]);
  await source.execute(`INSERT INTO account (id,installation_id,display_name,email,password_hash,role,enabled)
    VALUES (?,?,'Opérateur fictif','lecteur@example.invalid','hash','scanner',1)`,[scanner,installId]);
  await source.execute('INSERT INTO scanner_account (account_id,organisation_id,primary_slot) VALUES (?,?,1)',[scanner,orgId]);
  await source.execute("INSERT INTO scanner_scope (account_id,kind,target_id,created_by) VALUES (?,'event',?,?),(?,'session',?,?)",
    [scanner,offer,accountId,scanner,session,accountId]);
  await source.execute('INSERT INTO session (digest,account_id,expires_at) VALUES (?,?,UTC_TIMESTAMP(3)+INTERVAL 1 HOUR)',
    [randomBytes(32),scanner]);
  const digest=createHash('sha256').update(code).digest();
  await source.execute(`INSERT INTO card_access_decision (id,point_id,terminal_id,request_id,input_digest,person_id,allowed,reason)
    VALUES (?,?,?,?,?,?,1,'allowed'),(?,?,?,?,?,NULL,0,'invalid-card')`,
    [randomUUID(),point,terminal,randomUUID(),digest,member,randomUUID(),point,terminal,randomUUID(),randomBytes(32)]);
  await source.execute(`INSERT INTO identity_event (account_id,action,subject_id,profile_code,profile_version,reference)
    VALUES (?,'card.simple-verified',NULL,'association-commune',2,'dedicated:active')`,[scanner]);

  const attestationDoc=randomUUID(),attestationFile=randomUUID(),attestationId=randomUUID(),participantAccount=randomUUID();
  const attestationPdf=Buffer.from('%PDF-1.4\n% attestation fictive de restauration B19\n%%EOF');
  await source.execute("INSERT INTO archive_document (id,organisation_id,kind,title,location,reference,account_id) VALUES (?,?,'other','Attestation B19','Archive privée','RECETTE',?)",[attestationDoc,orgId,accountId]);
  await source.execute("INSERT INTO archive_file (id,organisation_id,document_id,mime,size,sha256,content,account_id) VALUES (?,?,?,'application/pdf',?,?,?,?)",
    [attestationFile,orgId,attestationDoc,attestationPdf.length,createHash('sha256').update(attestationPdf).digest('hex'),attestationPdf,accountId]);
  await source.execute(`INSERT INTO activity_attestation (id,organisation_id,application_id,person_id,file_id,title_fr,title_ar,issued_on,issued_reference,recorded_by)
    VALUES (?,?,?,?,?,'Attestation fictive','شهادة افتراضية','2020-01-01','RECETTE',?)`,
    [attestationId,orgId,application,external,attestationFile,accountId]);
  await source.execute("INSERT INTO account (id,installation_id,display_name,email,password_hash,role,enabled) VALUES (?,?,'Participant fictif','participant-b19@example.invalid','pending-enrolment','individual',0)",[participantAccount,installId]);
  await source.execute('INSERT INTO account_person (account_id,person_id) VALUES (?,?)',[participantAccount,external]);
  await source.execute('INSERT INTO identity_credential (account_id,invitation_digest,invitation_until,participant_application_id) VALUES (?,?,UTC_TIMESTAMP(3)+INTERVAL 1 HOUR,?)',
    [participantAccount,randomBytes(32),application]);
  // A reconciled fee must survive with its exact allocation and balanced postings.
  const [bank,debtors,revenue,exercise,invoiceEntry,paymentEntry,receivable,payment]=Array.from({length:8},()=>randomUUID()) as [string,string,string,string,string,string,string,string];
  for(const [id,code,kind] of [[bank,'512','bank'],[debtors,'411','receivable'],[revenue,'700','revenue']] as const) {
    await source.execute('INSERT INTO finance_account (id,organisation_id,code,label,kind,reference) VALUES (?,?,?,?,?,?)',[id,orgId,code,'Compte '+code,kind,'RECETTE']);
  }
  await source.execute("INSERT INTO finance_exercise (id,organisation_id,starts_on,ends_on,reference) VALUES (?,?,'2020-01-01','2020-12-31','RECETTE')",[exercise,orgId]);
  await source.execute(`INSERT INTO finance_entry (id,exercise_id,number,journal,entry_date,label,account_id,reference) VALUES
    (?,?,1,'sales','2020-01-01','Créance fictive',?,'RECETTE'),(?,?,2,'bank','2020-01-02','Règlement fictif',?,'RECETTE')`,
    [invoiceEntry,exercise,accountId,paymentEntry,exercise,accountId]);
  await source.execute(`INSERT INTO finance_line (entry_id,position,ledger_id,debit,credit) VALUES
    (?,0,?,100000,0),(?,1,?,0,100000),(?,0,?,100000,0),(?,1,?,0,100000)`,
    [invoiceEntry,debtors,invoiceEntry,revenue,paymentEntry,bank,paymentEntry,debtors]);
  await source.execute(`INSERT INTO finance_receivable (id,person_id,kind,label,amount,due_on,entry_id,reference,application_id,account_id,amount_state)
    VALUES (?,?,'activity','Stage fictif',100000,'2020-01-31',?,'RECETTE',?,?,'approved')`,[receivable,external,invoiceEntry,application,accountId]);
  await source.execute(`INSERT INTO finance_payment (id,organisation_id,payer,payer_person_id,method,external_reference,amount,received_on,bank_id,state,declared_account,reconciled_account,entry_id,reference)
    VALUES (?,?,'Participant fictif',?,'ccp','RECETTE-B19',100000,'2020-01-02',?,'reconciled',?,?,?,'RECETTE')`,
    [payment,orgId,external,bank,accountId,accountId,paymentEntry]);
  await source.execute('INSERT INTO finance_allocation (payment_id,receivable_id,amount) VALUES (?,?,100000)',[payment,receivable]);
  await source.execute('UPDATE activity_offer SET fee_required=1 WHERE id=?',[offer]);
  const written = await backup(source, { ...settings, file });
  assert.ok(written.rows >= 6);
  const target = await database();
  await restore(target, { ...settings, file });
  const [restored] = await target.query<(RowDataPacket & { mime: string; content: Buffer; sha256: string })[]>(
    'SELECT mime,content,sha256 FROM archive_file WHERE id=?', [fileId]);
  assert.equal(restored[0]!.mime, 'application/pdf');
  assert.deepEqual(restored[0]!.content, pdf);
  const tables=['member_card','member_card_photo','card_print_template','activity_ticket','ticket_policy','ticket_event_entry',
    'card_event_admission','activity_session_offer','activity_attendance','card_access_point','card_access_terminal','card_reader_equipment',
    'card_access_decision','scanner_account','scanner_scope','identity_event','activity_attestation','archive_file','identity_credential','account_person','finance_account','finance_exercise','finance_entry','finance_line','finance_receivable','finance_payment','finance_allocation'];
  const dump=async(pool:Pool,table:string)=>(await pool.query<RowDataPacket[]>('SELECT * FROM `'+table+'` ORDER BY 1,2'))[0];
  for(const table of tables){
    const before=await dump(source,table);
    assert.ok(before.length>0,table);
    assert.deepEqual(await dump(target,table),before,table);
  }
  assert.equal((await dump(source,'session')).length,1);
  assert.equal((await dump(target,'session')).length,0);
  const raw=await readFile(file);
  for(const secret of [code,ticketCode,readerSecret,localKey,photo,attestationPdf])assert.ok(!raw.includes(secret));
  // Same instance/key, same opaque title, same states and no duplicate entry
  // through the replacement. A restored external participant is not a member.
  const current=await cardFromToken(target,config,code),previous=await cardFromToken(target,config,oldCode);
  assert.ok(current&&previous);
  assert.equal(cardState(current),'active');
  assert.equal(cardState(previous),'replaced');
  assert.equal(current.id,card);
  assert.equal(await cardFromToken(target,{...config,identityKey:randomBytes(32)},code),undefined);
  await transaction(target,async(db)=>{
    const loaded=await ticketFromToken(db,config,ticketCode),revoked=await ticketFromToken(db,config,oldTicketCode);
    assert.ok(loaded&&revoked);
    assert.equal(loaded.id,ticket);
    assert.equal(loaded.member_active,0);
    assert.equal(await ticketState(db,loaded),'active');
    assert.equal(await ticketState(db,revoked),'revoked');
    const policy=await eventPolicy(db,orgId,offer);
    assert.ok(policy);
    assert.deepEqual(await configuredEventEntry(db,policy,offer,external,scanner,{ticket:ticket}),{allowed:false,reason:'already-entered'});
    assert.deepEqual(await configuredEventEntry(db,policy,offer,member,scanner,{card:card}),{allowed:false,reason:'already-entered'});
  });
  assert.deepEqual(await dump(target,'ticket_event_entry'),await dump(source,'ticket_event_entry'));

  await t.test('point de reprise complet : base, identité, activation et données privées', async () => {
    const privateStorage = join(folder, 'private');
    await mkdir(join(privateStorage, 'archives'), { recursive: true, mode: 0o700 });
    await mkdir(join(privateStorage, 'updates'), { mode: 0o700 });
    const privateBytes = randomBytes(140_000);
    await writeFile(join(privateStorage, 'archives', 'justificatif.bin'), privateBytes);
    await writeFile(join(privateStorage, 'updates', 'archive-deja-telechargee'), 'contenu de recette');
    const instance = await ensureInstanceKey(privateStorage);
    const activation = { activationId: randomUUID(), server: 'https://editeur.example.invalid' };
    await activationStore(privateStorage).write(activation);
    const sealed = await saveCheckpoint(source, { privateStorage, installationId: installId, migrations: nassijMigrations,
      version: '1.1.0', passphrase, environment: { NASSIJ_INSTALLATION_ID: installId, NASSIJ_PUBLIC_ORIGIN: config.origin,
        NASSIJ_IDENTITY_KEY: localKey.toString('base64url'), NASSIJ_BACKUP_PASSPHRASE: passphrase } });
    assert.deepEqual(await verifyCheckpoint(sealed.directory, passphrase), { installationId: installId, version: '1.1.0', rows: written.rows });
    const recover = join(folder, 'recuperation');
    await assert.rejects(unpackCheckpoint(sealed.directory, 'autre phrase fictive', recover), /BACKUP_UNREADABLE/);
    await assert.rejects(stat(recover), { code: 'ENOENT' });
    await unpackCheckpoint(sealed.directory, passphrase, recover);
    const material = JSON.parse(await readFile(join(recover, 'configuration.json'), 'utf8'));
    assert.equal(material.NASSIJ_IDENTITY_KEY, localKey.toString('base64url'));
    assert.equal(material.NASSIJ_PUBLIC_ORIGIN, config.origin);
    assert.equal(material.NASSIJ_BACKUP_PASSPHRASE, undefined);
    const recoveredStorage = join(recover, 'private');
    assert.equal((await readInstanceKey(recoveredStorage))?.thumbprint, instance.thumbprint);
    assert.deepEqual(await activationStore(recoveredStorage).read(), activation);
    assert.deepEqual(await readFile(join(recoveredStorage, 'archives', 'justificatif.bin')), privateBytes);
    await assert.rejects(stat(join(recoveredStorage, 'updates')), { code: 'ENOENT' });
    const encrypted = await readFile(join(sealed.directory, 'installation.nsb'));
    assert.ok(!encrypted.includes(privateBytes.subarray(0, 64)));
    assert.ok(!encrypted.includes(localKey.toString('base64url')));

    const restoredDatabase = await database();
    const savedDatabase = join(sealed.directory, 'database.nsb');
    await restore(restoredDatabase, { ...settings, file: savedDatabase });
    for (const table of ['installation', 'member_card_photo', 'archive_file', 'licence_history']) {
      assert.deepEqual(await dump(restoredDatabase, table), await dump(source, table), table);
    }
    assert.equal((await dump(restoredDatabase, 'session')).length, 0);
    const captured = await readFile(savedDatabase);
    captured[captured.length - 1] = captured.at(-1)! ^ 1;
    await writeFile(savedDatabase, captured);
    await assert.rejects(verifyCheckpoint(sealed.directory, passphrase), /CHECKPOINT_UNREADABLE/);
  });
});
