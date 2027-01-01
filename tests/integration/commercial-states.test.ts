// Expiry, suspension, revocation and reissue of commercial titles (D-110 to D-114). Fictitious data only.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { calculateJwkThumbprint, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { readLease } from '../../packages/contracts/src/licence-v3.ts';
import { createConnection } from 'mysql2/promise';
import type { RowDataPacket } from 'mysql2/promise';
import { confirmActivation, continuityExport, releaseTitle, renewLease, revokeTitle, startActivation } from '../../apps/licence-server/src/activation.ts';
import { approveReview, confirmPayment, correctOfficialNames, customerHistory, digest, issueKey, issueManualTitle, orderOffer, reconcileSlickPay, refuseReview, registerCustomer, renewTitle, startSlickPay } from '../../apps/licence-server/src/register.ts';
import { publisherFigures } from '../../apps/licence-server/src/insights.ts';
import { slickPay } from '../../apps/licence-server/src/slickpay.ts';
import { allowReissue, confirmSportClub, correctSportClub, flagCustomer, reinstateTitle, resumeTitle, suspendTitle, unflagCustomer } from '../../apps/licence-server/src/standing.ts';
import { migrate, openDatabase } from '../../packages/shared/src/database.ts';

const licenceMigrations = new URL('../../apps/licence-server/migrations/', import.meta.url);
const sale = { termsVersion: 'recette-1', offerUnqualified: true };
const operator = 'operateur fictif';
const reason = 'motif fictif de recette';
const publisherKey = randomBytes(32);

test('états commerciaux : migration, révocation, suspension, renouvellement et déclarations', { timeout: 180_000 }, async (t) => {
  const host = process.env.NASSIJ_TEST_DB_HOST ?? '127.0.0.1';
  const port = Number(process.env.NASSIJ_TEST_DB_PORT ?? 3306);
  const rootPassword = process.env.NASSIJ_TEST_DB_PASSWORD;
  assert.ok(rootPassword, 'NASSIJ_TEST_DB_PASSWORD is required for the dedicated test server');
  const admin = await createConnection({ host, port, user: process.env.NASSIJ_TEST_DB_USER ?? 'root', password: rootPassword });
  const cleanup: Array<() => Promise<unknown>> = [() => admin.end()];
  t.after(async () => {
    for (const step of cleanup.reverse()) await step();
  });
  const name = 'nassij_states_' + randomBytes(5).toString('hex');
  const user = name.slice(7);
  const accountPassword = randomBytes(24).toString('hex');
  await admin.query('CREATE DATABASE `' + name + '` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
  await admin.query(`CREATE USER '${user}'@'%' IDENTIFIED BY ?`, [accountPassword]);
  await admin.query('GRANT ALL ON `' + name + "`.* TO '" + user + "'@'%'");
  const pool = openDatabase({ host, port, database: name, user, password: accountPassword });
  cleanup.push(async () => {
    await pool.end();
    await admin.query('DROP DATABASE IF EXISTS `' + name + '`');
    await admin.query(`DROP USER IF EXISTS '${user}'@'%'`);
  });

  // A server already in service at 007, with a title, is brought to the current schema.
  const earlier = await mkdtemp(join(tmpdir(), 'nassij-licence-007-'));
  cleanup.push(() => rm(earlier, { recursive: true, force: true }));
  for (const file of await readdir(licenceMigrations)) {
    if (file < '008') await copyFile(new URL(file, licenceMigrations), join(earlier, file));
  }
  await migrate(pool, 'licence', pathToFileURL(earlier + '/'));
  const [oldCustomer, oldOrder, oldTitle] = ['1', '2', '3'].map((n) => n.repeat(8) + '-1111-4111-8111-111111111111');
  await pool.execute(`INSERT INTO customer (id,organisation_name,nature,email,password_hash)
    VALUES (?,'Association fictive Ancienne','association','ancienne@example.invalid','x')`, [oldCustomer!]);
  await pool.execute(`INSERT INTO purchase_order (id,customer_id,offer,catalogue_version,price_dzd,terms_version,state)
    VALUES (?,?,'essentiel',1,0,'recette-1','fulfilled')`, [oldOrder!, oldCustomer!]);
  const historic = randomBytes(32).toString('base64url');
  await pool.execute(`INSERT INTO title (id,customer_id,order_id,edition,term,software_version,valid_until,key_digest)
    VALUES (?,?,?,'essentiel','annual','0.1.0',UTC_TIMESTAMP(3)+INTERVAL 30 DAY,?)`,
  [oldTitle!, oldCustomer!, oldOrder!, digest(historic)]);
  await migrate(pool, 'licence', licenceMigrations);

  await t.test('une clé historique est inchangée avant remplacement explicite et la suivante reste unique', async () => {
    const title = oldTitle!;
    const customer = oldCustomer!;
    const read = () => issueKey(pool, title, { customer }, publisherKey);
    await assert.rejects(read(), /LICENCE_KEY_REPLACEMENT_REQUIRED/);
    await assert.rejects(issueKey(pool, title, { operator }, publisherKey), /LICENCE_KEY_REPLACEMENT_REQUIRED/);
    await assert.rejects(issueKey(pool, title, { customer: randomUUID(), replace: true }, publisherKey), /NOT_FOUND/);
    const [rows] = await pool.execute<RowDataPacket[]>('SELECT key_digest,key_sealed FROM title WHERE id=?', [title]);
    assert.deepEqual(rows[0]?.key_digest, digest(historic));
    assert.equal(rows[0]?.key_sealed, null);
    const { licenceKey } = await issueKey(pool, title, { customer, replace: true }, publisherKey);
    assert.notEqual(licenceKey, historic);
    assert.deepEqual(await Promise.all([read(), issueKey(pool, title, { operator }, publisherKey)]),
      [{ licenceKey }, { licenceKey }]);
    const [replaced] = await pool.execute<RowDataPacket[]>('SELECT key_digest,key_sealed FROM title WHERE id=?', [title]);
    assert.deepEqual(replaced[0]?.key_digest, digest(licenceKey));
    assert.equal(replaced[0]?.key_sealed.includes(Buffer.from(licenceKey)), false);
  });

  // A declaration is what the organisation says of itself; nothing here is an official verification.
  const declared = (registrationNumber: string, registrationWilaya = 16, registrationScope = 'commune') =>
    ({ registrationNumber, registrationAuthority: 'Autorité fictive', registrationScope, registrationWilaya });
  const register = async (organisationName: string, registration: ReturnType<typeof declared> | string | undefined,
    email: string, nature = 'association') => (await registerCustomer(pool, { organisationName,
    officialNameFr: organisationName, officialNameAr: 'هيئة تجريبية',
    ...(typeof registration === 'string' ? declared(registration) : registration), nature, email,
    password: 'mot de passe fictif long' })).id;
  const order = (customer: string, offer: string) => orderOffer(pool, customer, { offer, acceptedTerms: sale.termsVersion }, sale);
  const free = async (customer: string) => ((await order(customer, 'essentiel')) as { titleId: string }).titleId;
  // A request held for a person to examine: no title is issued.
  const held = async (customer: string, ...reasons: string[]) => {
    const asked = await order(customer, 'essentiel') as { orderId: string; state: string };
    assert.equal(asked.state, 'pending-review');
    const [rows] = await pool.execute<(RowDataPacket & { review_reasons: string })[]>(
      'SELECT review_reasons FROM purchase_order WHERE id=?', [asked.orderId]);
    assert.deepEqual(rows[0]!.review_reasons.split(','), reasons);
    return asked.orderId;
  };
  const decision = (orderId: string) => ({ orderId, operator, reason: 'pièces fictives examinées' });
  let paid = 0;
  const pay = (orderId: string) => confirmPayment(pool, { orderId, reference: 'REF-' + ++paid, operator });
  const ends = async (title: string) => {
    const [rows] = await pool.execute<(RowDataPacket & { valid_until: string })[]>('SELECT valid_until FROM title WHERE id=?', [title]);
    return Date.parse(String(rows[0]!.valid_until).replace(' ', 'T') + 'Z');
  };
  const set = (title: string, days: number) =>
    pool.execute('UPDATE title SET valid_until=UTC_TIMESTAMP(3)+INTERVAL ? DAY WHERE id=?', [days, title]);
  const events = async (subject: string) => (await pool.execute<(RowDataPacket & { action: string; actor: string })[]>(
    'SELECT action,actor FROM commerce_event WHERE subject_id=? ORDER BY id', [subject]))[0];
  const renew = (customer: string, title: string) =>
    renewTitle(pool, customer, title, { acceptedTerms: sale.termsVersion }, sale);

  await t.test('données antérieures conservées : la licence existante se renouvelle', async () => {
    const [legacy] = await pool.execute<RowDataPacket[]>(
      'SELECT official_name_fr,official_name_ar FROM customer WHERE id=?', [oldCustomer!]);
    assert.equal(legacy[0]?.official_name_fr, null);
    assert.equal(legacy[0]?.official_name_ar, null);
    const originalEnd = await ends(oldTitle!);
    const examination = await renew(oldCustomer!, oldTitle!);
    assert.ok('orderId' in examination);
    assert.equal(examination.state, 'pending-review');
    assert.deepEqual(await renew(oldCustomer!, oldTitle!), examination);
    assert.equal(await ends(oldTitle!), originalEnd);
    assert.equal((await approveReview(pool, decision(examination.orderId))).titleId, oldTitle);
    assert.ok(await ends(oldTitle!) > Date.now() + 360 * 86_400_000);
  });

  await t.test('une dénomination officielle manquante exige un examen avant délivrance', async () => {
    const hold = await registerCustomer(pool, { organisationName: 'Association fictive des Érables',
      officialNameFr: 'Association fictive des Érables', ...declared('DOSSIER-INCOMPLET'), nature: 'association',
      email: 'dossier-incomplet@example.invalid', password: 'mot de passe fictif long' });
    const orderId = await held(hold.id, 'identity-incomplete');
    assert.equal((await customerHistory(pool, hold.id)).titles.length, 0);
    const next = await orderOffer(pool, hold.id, { offer: 'essentiel', acceptedTerms: sale.termsVersion,
      officialNameFr: 'Nom de remplacement non autorisé', officialNameAr: 'جمعية القيقب التجريبية' }, sale);
    assert.equal('orderId' in next ? next.orderId : null, orderId);
    const [holder] = await pool.execute<RowDataPacket[]>(
      'SELECT official_name_fr,official_name_ar,registration_revision FROM customer WHERE id=?', [hold.id]);
    assert.equal(holder[0]?.official_name_fr, 'Association fictive des Érables');
    assert.equal(holder[0]?.official_name_ar, 'جمعية القيقب التجريبية');
    await assert.rejects(approveReview(pool, { ...decision(orderId), registrationRevision: 1 }), /REQUEST_STATE_CONFLICT/);
    const title = await approveReview(pool, { ...decision(orderId), registrationRevision: holder[0]?.registration_revision });
    assert.ok(title.titleId);
    await correctOfficialNames(pool, hold.id, operator, { officialNameFr: 'Association fictive des Érables',
      officialNameAr: 'نادي رياضي للهواة تجريبي', registrationRevision: String(holder[0]?.registration_revision),
      reason: 'Nouvelles pièces fictives examinées' });
    await set(title.titleId!, 25);
    const renewal = await renew(hold.id, title.titleId!);
    assert.ok('orderId' in renewal);
    assert.equal(renewal.state, 'pending-review');
  });

  await t.test('chacune des dénominations officielles peut déclencher le réexamen', async () => {
    for (const [index, names] of [
      { officialNameFr: 'Club sportif amateur des Ormes', officialNameAr: 'جمعية الأورام التجريبية' },
      { officialNameFr: 'Association des Jardins fictifs', officialNameAr: 'نادي رياضي للهواة تجريبي' },
    ].entries()) {
      const customer = await registerCustomer(pool, { organisationName: 'Association fictive de recette',
        ...declared('NOMS-RECETTE-' + index), ...names, nature: 'association', email: `declared-${index}@example.invalid`,
        password: 'mot de passe fictif long' });
      await held(customer.id, 'csa-name-v1');
      const [titles] = await pool.execute<RowDataPacket[]>('SELECT id FROM title WHERE customer_id=?', [customer.id]);
      assert.equal(titles.length, 0);
    }
  });

  await t.test('un CSA confirmé suit sa référence et conserve son historique', async () => {
    const id = await register('Association fictive de l’Est', 'REG-CSA-42', 'identite-csa@example.invalid');
    const disputed = await register('C.S.A. fictif de l’Est', 'REG-CSA-42', 'identite-pending@example.invalid');
    const titleId = await free(id);
    const orderId = await held(disputed, 'duplicate', 'csa-name-v1');
    const { licenceKey } = await issueKey(pool, titleId, { customer: id }, publisherKey);
    const instance = await generateKeyPair('EdDSA', { extractable: true });
    const instanceKey = await exportJWK(instance.publicKey);
    const activation = { licenceKey, installationId: randomUUID(), domain: 'atelier.example.dz', instanceKey };
    const pending = await startActivation(pool, activation);
    const signer = await generateKeyPair('EdDSA');
    const thumbprint = await calculateJwkThumbprint(instanceKey);
    const issuer = { privateKey: signer.privateKey, keyId: 'recette-identite',
      leaseSeconds: 86400, verifyDomain: async () => thumbprint };
    const signed = (purpose: 'confirm' | 'renew', profileBinding = false, expectedNature?: string) =>
      new SignJWT({ activationId: pending.activationId, profileBinding, expectedNature })
      .setProtectedHeader({ alg: 'EdDSA', typ: 'nassij-instance-request+jwt' })
      .setAudience(purpose).setJti(randomUUID()).setIssuedAt().sign(instance.privateKey);
    await assert.rejects(confirmActivation(pool, issuer, { request: await signed('confirm', true, 'csa-unisport') }),
      /LICENCE_EDITION_INCOMPATIBLE/);
    const [blocked] = await pool.execute<RowDataPacket[]>('SELECT state FROM activation WHERE id=?', [pending.activationId]);
    assert.equal(blocked[0]?.state, 'pending');
    const initial = await confirmActivation(pool, issuer, { request: await signed('confirm') });
    assert.ok(initial.token);
    const keys = new Map([[issuer.keyId, signer.publicKey]]);
    assert.equal((await readLease(initial.token, activation.installationId, 'recette', keys)).holderNature, undefined);
    await assert.rejects(confirmActivation(pool, issuer, { request: await signed('confirm', true, 'csa-omnisports') }),
      /LICENCE_EDITION_INCOMPATIBLE/);
    const enriched = await confirmActivation(pool, issuer, { request: await signed('confirm', true, 'association') });
    assert.equal((await readLease(enriched.token, activation.installationId, 'recette', keys)).holderNature, 'association');
    await confirmSportClub(pool, { customerId: id, nature: 'csa-unisport', operator, reason });
    assert.equal((await events(id)).at(-1)?.action, 'customer.csa-confirmed');
    await assert.rejects(confirmSportClub(pool, { customerId: id, nature: 'csa-unisport', operator, reason }),
      /REQUEST_STATE_CONFLICT/);
    await assert.rejects(approveReview(pool, decision(orderId)), /OFFER_NOT_ELIGIBLE/);
    await assert.rejects(issueKey(pool, titleId, { customer: id }, publisherKey), /OFFER_NOT_ELIGIBLE/);
    await assert.rejects(startActivation(pool, activation), /OFFER_NOT_ELIGIBLE/);
    await assert.rejects(confirmActivation(pool, issuer, { request: await signed('confirm') }), /OFFER_NOT_ELIGIBLE/);
    await assert.rejects(renewLease(pool, issuer, { request: await signed('renew') }), /OFFER_NOT_ELIGIBLE/);
    await set(titleId, 25);
    const earlierEnd = await ends(titleId);
    await assert.rejects(renew(id, titleId), /OFFER_NOT_ELIGIBLE/);
    assert.equal(await ends(titleId), earlierEnd);
    assert.equal((await customerHistory(pool, id)).titles[0]?.id, titleId);
    assert.ok((await releaseTitle(pool, titleId, { customer: id }, reason)).released);
    assert.equal((await customerHistory(pool, id)).titles[0]?.activation_state, 'released');
    const alias = await register('Nouvelle association fictive', undefined, 'identite-alias@example.invalid');
    await assert.rejects(orderOffer(pool, alias, { offer: 'essentiel', acceptedTerms: sale.termsVersion,
      ...declared('reg csa 42') }, sale), /OFFER_NOT_ELIGIBLE/);
    assert.equal((await order(id, 'pro-annual')).state, 'pending-payment');
    await assert.rejects(correctSportClub(pool, { customerId: alias, operator, reason }), /REQUEST_STATE_CONFLICT/);
    await correctSportClub(pool, { customerId: id, operator, reason: 'Nouveau justificatif fictif examiné' });
    assert.ok((await issueKey(pool, titleId, { customer: id }, publisherKey)).licenceKey);
    assert.equal((await events(id)).at(-1)?.action, 'customer.csa-corrected');
  });

  await t.test('dénomination évocatrice d’un CSA : examen motivé, puis contrôle du profil réel', async () => {
    const names = ['C.S.A. fictif', 'ＣＳＡ fictif des Ormes', 'Clüb de sport amateur fictif', 'Club omnisport amateur fictif',
      'النَّادِي الرِّيَاضِي الهَاوِي التجريبي', 'نادي رياضي للهواة تجريبي'];
    for (const [index, name] of names.entries()) {
      const customer = await register(name, 'CSA-TEST-' + index, `sport-name-${index}@example.invalid`);
      const orderId = await held(customer, 'csa-name-v1');
      const [titles] = await pool.query<RowDataPacket[]>('SELECT id FROM title WHERE customer_id=?', [customer]);
      assert.equal(titles.length, 0);
      if (index === 0) {
        const granted = await approveReview(pool, decision(orderId));
        assert.ok(granted.titleId);
        assert.equal((await events(orderId)).at(-1)?.action, 'order.review-approved');
      } else if (index === 1) {
        // The editor has identified the actual legal category after the request was held.
        await pool.execute("UPDATE customer SET nature='csa-unisport' WHERE id=?", [customer]);
        await assert.rejects(approveReview(pool, decision(orderId)), /OFFER_NOT_ELIGIBLE/);
        await assert.rejects(order(customer, 'essentiel'), /OFFER_NOT_ELIGIBLE/);
      }
    }
    for (const [index, name] of ['Association fictive ACSA Club Sport', 'جمعية نشاط رياضي تجريبية'].entries()) {
      const customer = await register(name, 'SPORT-ASSO-' + index, `sport-asso-${index}@example.invalid`);
      assert.ok(await free(customer));
    }
  });

  const amis = await register('Association fictive Les Amis de l’Étoile', 'W16-000 123', 'amis@example.invalid');
  const revoked = await free(amis);

  await t.test('révocation : une nouvelle demande est examinée, quel que soit le compte ou l’écriture', async () => {
    await revokeTitle(pool, { titleId: revoked, operator, reason });
    const own = await held(amis, 'revoked-before');
    assert.equal(await held(amis, 'revoked-before'), own);
    await assert.rejects(pay(own), /REQUEST_STATE_CONFLICT/);
    await refuseReview(pool, decision(own));
    assert.deepEqual((await events(own)).map((event) => event.action),
      ['order.created', 'order.review-requested', 'order.review-refused']);
    const sameNumber = await register('Autre raison fictive', 'w16/000123', 'autre@example.invalid');
    await held(sameNumber, 'revoked-before');
    const sameName = await register('ASSOCIATION FICTIVE  les amis de l etoile', declared('31-999', 31), 'nom@example.invalid');
    await held(sameName, 'revoked-before');
    const unrelated = await register('Association fictive Voisine', 'W16-777', 'voisine@example.invalid');
    assert.ok(await free(unrelated));
  });

  await t.test('un numéro seul n’identifie pas : l’autorité, la portée et la wilaya comptent', async () => {
    const first = await register('Association fictive Alpha', declared('77/2020', 16), 'alpha@example.invalid');
    assert.ok(await free(first));
    const elsewhere = await register('Association fictive Bêta', declared('77/2020', 31), 'beta@example.invalid');
    assert.ok(await free(elsewhere));
    const otherLevel = await register('Association fictive Gamma', declared('77/2020', 16, 'wilaya'), 'gamma@example.invalid');
    assert.ok(await free(otherLevel));
    const twin = await register('Association fictive Delta', declared('77-2020', 16), 'delta@example.invalid');
    await held(twin, 'duplicate');
    const homonym = await register('association fictive alpha', declared('1/2021', 16), 'alpha2@example.invalid');
    await held(homonym, 'duplicate');
    const national = await register('Association fictive Nationale', declared('5/2019', 16, 'national'), 'n1@example.invalid');
    assert.ok(await free(national));
    const moved = await register('Association fictive Autre Siège', declared('5/2019', 31, 'national'), 'n2@example.invalid');
    await held(moved, 'duplicate');
  });

  await t.test('deux demandes simultanées pour la même organisation : une seule délivrance automatique', async () => {
    const asked = await Promise.all(['x', 'y'].map(async (n) => {
      const id = await register('Association fictive Simultanée', declared('8/2022'), n + '@example.invalid');
      return id;
    }));
    const states = await Promise.all(asked.map(async (id) => ((await order(id, 'essentiel')) as { state: string }).state));
    assert.deepEqual(states.sort(), ['fulfilled', 'pending-review']);
  });

  await t.test('suspicion de fraude signalée par l’éditeur : la demande est examinée', async () => {
    const doubtful = await register('Association fictive Douteuse', 'W16-321', 'douteuse@example.invalid');
    await flagCustomer(pool, { customerId: doubtful, operator, reason });
    await held(doubtful, 'flagged');
    await unflagCustomer(pool, { customerId: doubtful, operator, reason });
    assert.deepEqual((await events(doubtful)).map((event) => event.action).slice(-2),
      ['customer.review-flagged', 'customer.review-unflagged']);
  });

  await t.test('la gratuité demande la référence, l’autorité, la portée et la wilaya', async () => {
    const unnamed = await register('Association fictive Sans Numéro', undefined, 'sans@example.invalid');
    await assert.rejects(free(unnamed), /REGISTRATION_REQUIRED/);
    await assert.rejects(orderOffer(pool, unnamed,
      { offer: 'essentiel', acceptedTerms: sale.termsVersion, registrationNumber: 'W16-555' }, sale), /REGISTRATION_REQUIRED/);
    const given = await orderOffer(pool, unnamed,
      { offer: 'essentiel', acceptedTerms: sale.termsVersion, ...declared('W16-555') }, sale);
    assert.ok('titleId' in given);
    // Once recorded, the declaration is not replaced by another at a later order.
    await revokeTitle(pool, { titleId: (given as { titleId: string }).titleId, operator, reason });
    const later = await orderOffer(pool, unnamed,
      { offer: 'essentiel', acceptedTerms: sale.termsVersion, ...declared('W16-556') }, sale);
    assert.equal((later as { state: string }).state, 'pending-review');
  });

  await t.test('après révocation : délivrance par examen, autorisation ou réactivation, toujours journalisée', async () => {
    const orderId = await held(amis, 'revoked-before');
    const approved = (await approveReview(pool, decision(orderId))).titleId;
    assert.equal((await events(orderId)).at(-1)!.action, 'order.review-approved');
    assert.equal((await events(orderId)).at(-1)!.actor, operator);
    // The approved title lives on: the older revocation does not block its renewal.
    await set(approved, 30);
    await renew(amis, approved);
    await assert.rejects(approveReview(pool, decision(orderId)), /REQUEST_STATE_CONFLICT/);
    await assert.rejects(allowReissue(pool, { titleId: oldTitle!, operator, reason }), /REQUEST_STATE_CONFLICT/);
    await allowReissue(pool, { titleId: revoked, operator, reason });
    assert.equal(await free(amis), approved);
    await revokeTitle(pool, { titleId: approved, operator, reason });
    await held(amis, 'revoked-before');
    await reinstateTitle(pool, { titleId: approved, operator, reason });
    assert.equal(await free(amis), approved);
    assert.equal((await events(approved)).at(-1)!.action, 'title.reinstated');
  });

  await t.test('suspension : réversible, sans clé ni renouvellement ni nouvelle gratuité', async () => {
    const owner = await register('Association fictive Suspendue', 'W16-888', 'suspendue@example.invalid');
    const title = await free(owner);
    await set(title, 30);
    await suspendTitle(pool, { titleId: title, operator, reason });
    await assert.rejects(issueKey(pool, title, { customer: owner }, publisherKey), /TITLE_SUSPENDED/);
    await assert.rejects(renew(owner, title), /TITLE_SUSPENDED/);
    await set(title, -1);
    await held(owner, 'revoked-before');
    await set(title, 30);
    await assert.rejects(suspendTitle(pool, { titleId: title, operator, reason }), /REQUEST_STATE_CONFLICT/);
    await resumeTitle(pool, { titleId: title, operator, reason });
    assert.ok((await issueKey(pool, title, { customer: owner }, publisherKey)).licenceKey);
    assert.equal(await free(owner), title);
  });

  await t.test('Pro annuel : le renouvellement payé prolonge la même licence, même échue', async () => {
    const owner = await register('Association fictive Abonnée', undefined, 'abonnee@example.invalid');
    const first = await pay(((await order(owner, 'pro-annual')) as { orderId: string }).orderId);
    await assert.rejects(renew(owner, first.titleId), /RENEWAL_TOO_EARLY/);
    await set(first.titleId, -10);
    const asked = await renew(owner, first.titleId) as { orderId: string; state: string };
    assert.equal(asked.state, 'pending-payment');
    await assert.rejects(issueManualTitle(pool, { orderId: asked.orderId, operator, reason }), /REQUEST_STATE_CONFLICT/);
    assert.equal((await renew(owner, first.titleId) as { orderId: string }).orderId, asked.orderId);
    // A new purchase is not confused with the renewal waiting for payment.
    assert.notEqual(((await order(owner, 'pro-annual')) as { orderId: string }).orderId, asked.orderId);
    assert.ok(await ends(first.titleId) < Date.now());
    assert.equal((await pay(asked.orderId)).titleId, first.titleId);
    assert.ok(await ends(first.titleId) > Date.now() + 360 * 86_400_000);
    await set(first.titleId, 5);
    const again = await renew(owner, first.titleId) as { orderId: string };
    await revokeTitle(pool, { titleId: first.titleId, operator, reason });
    await assert.rejects(pay(again.orderId), /TITLE_REVOKED/);
  });

  await t.test('délivrance Pro motivée, unique et hors encaissements', async () => {
    const owner = await register('Club fictif de la Forêt', 'MANUEL-FICTIF', 'manuel-editeur@example.invalid', 'csa-unisport');
    await assert.rejects(free(owner), /OFFER_NOT_ELIGIBLE/);
    const { orderId } = await order(owner, 'pro-perpetual') as { orderId: string };
    const before = (await publisherFigures(pool)).sales;
    await assert.rejects(issueManualTitle(pool, { orderId, operator, reason: 'ok' }), /INVALID_REQUEST/);
    await assert.rejects(issueManualTitle(pool, { orderId: oldOrder!, operator, reason }), /REQUEST_STATE_CONFLICT/);
    const issue = () => issueManualTitle(pool, { orderId, operator, reason });
    const [first, second] = await Promise.all([issue(), issue()]);
    assert.deepEqual(first, second);
    await assert.rejects(pay(orderId), /REQUEST_STATE_CONFLICT/);
    assert.deepEqual((await publisherFigures(pool)).sales, before);
    const [orders] = await pool.execute<RowDataPacket[]>(
      'SELECT price_dzd,payment_method,manual_issue_reason FROM purchase_order WHERE id=?', [orderId]);
    assert.equal(orders[0]?.price_dzd, 250000);
    assert.equal(orders[0]?.payment_method, null);
    assert.equal(orders[0]?.manual_issue_reason, reason);
    const history = await customerHistory(pool, owner);
    assert.equal(history.titles.length, 1);
    assert.equal(history.titles[0]?.term, 'perpetual');
    assert.equal(history.titles[0]?.valid_until, null);
  });

  await t.test('SlickPay éditeur : une facture, état relu, preuves concordantes et une seule délivrance', async () => {
    const customer = await register('Association fictive de la Clairière', undefined, 'slick-fictif@example.invalid');
    const { orderId } = await order(customer, 'pro-annual') as { orderId: string };
    const account = randomUUID();
    const contact = randomUUID();
    const checkout = 'https://devapi.slick-pay.com/api/v2/users/invoices/satim/payment/FACTURE-FICTIVE';
    const recap = (id: string) => 'https://recette.example.invalid/compte/commandes/' + id;
    const returnUrl = recap(orderId);
    let expectedOrderId = orderId;
    let created = 0;
    let answer: object = { success: 1, completed: 0 };
    const provider = slickPay({ bearer: 'transport-fictif', account, contact }, async (url, init) => {
      const path = new URL(String(url));
      assert.equal(path.origin, 'https://devapi.slick-pay.com');
      assert.equal(init?.redirect, 'error');
      if (init?.method === 'POST') {
        assert.deepEqual(JSON.parse(String(init.body)), { amount: 35000, account, contact, note: expectedOrderId,
          url: recap(expectedOrderId),
          items: [{ name: 'NASSIJ Pro annuel', price: 35000, quantity: 1 }] });
        created++;
        return Response.json({ success: 1, id: 170 + created, url: checkout });
      }
      assert.equal(path.pathname, '/api/v2/users/invoices/' + (170 + created));
      return Response.json(answer);
    });
    const action = { orderId, customer };
    await assert.rejects(startSlickPay(pool, provider, { ...action, customer: randomUUID(), returnUrl }), /NOT_FOUND/);
    const attempts = await Promise.allSettled(Array.from({ length: 3 }, () =>
      startSlickPay(pool, provider, { ...action, returnUrl })));
    assert.equal(attempts.filter((attempt) => attempt.status === 'fulfilled').length > 0, true);
    assert.equal(created, 1);
    assert.equal(await startSlickPay(pool, provider, { ...action, returnUrl }), checkout);
    await assert.rejects(pay(orderId), /SLICKPAY_RECONCILIATION_REQUIRED/);
    await assert.rejects(issueManualTitle(pool, { orderId, operator, reason }), /SLICKPAY_RECONCILIATION_REQUIRED/);
    assert.equal(await reconcileSlickPay(pool, provider, action), 'pending');

    // Fictitious contract evidence for the software checks only. It does not certify the merchant or the sandbox.
    const paid = { id: 171, account, note: orderId, currency: 'DZD', amount: '35000.00', paid_amount: 35000, payment_status: 'paid' };
    for (const mismatch of [
      { paid_amount: 1 }, { currency: 'EUR' }, { note: randomUUID() }, { account: randomUUID() }, { id: 172 },
      { paid_amount: undefined }, { amount: 250000, paid_amount: 250000 },
    ]) {
      answer = { success: 1, completed: 1, data: { ...paid, ...mismatch } };
      assert.equal(await reconcileSlickPay(pool, provider, action), 'review');
      assert.equal((await customerHistory(pool, customer)).titles.length, 0);
    }
    answer = { success: 1, completed: 0, data: paid };
    assert.equal(await reconcileSlickPay(pool, provider, action), 'review');
    await pool.execute('UPDATE slickpay_invoice SET created_at=UTC_TIMESTAMP(3)-INTERVAL 5 DAY WHERE order_id=?', [orderId]);
    answer = { success: 1, completed: 1, data: paid };
    assert.deepEqual(await Promise.all([reconcileSlickPay(pool, provider, action),
      reconcileSlickPay(pool, provider, { orderId, operator })]), ['confirmed', 'confirmed']);
    const history = await customerHistory(pool, customer);
    assert.equal(history.titles.length, 1);
    assert.equal(history.orders[0]?.state, 'fulfilled');
    assert.equal((await events(orderId)).filter((event) => event.action === 'order.slickpay-confirmed').length, 1);
    const title = String(history.titles[0]?.id);
    await set(title, 8);
    const renewal = await renew(customer, title) as { orderId: string };
    expectedOrderId = renewal.orderId;
    await startSlickPay(pool, provider, { ...renewal, customer, returnUrl: recap(renewal.orderId) });
    answer = { success: 1, completed: 1, data: { ...paid, id: 172, note: renewal.orderId } };
    await suspendTitle(pool, { titleId: title, operator, reason });
    const ending = await ends(title);
    assert.equal(await reconcileSlickPay(pool, provider, { ...renewal, operator }), 'review');
    assert.equal(await ends(title), ending);
    await resumeTitle(pool, { titleId: title, operator, reason });
    assert.equal(await reconcileSlickPay(pool, provider, { ...renewal, operator }), 'confirmed');
    assert.ok(await ends(title) > ending + 364 * 86_400_000);
    assert.deepEqual((await customerHistory(pool, customer)).titles.map((row) => row.id), [title]);
  });

  await t.test('SlickPay éditeur : refus certain réessayable, issue inconnue réservée au rapprochement', async () => {
    const customer = await register('Association fictive du Canal', undefined, 'slick-incertain@example.invalid');
    const { orderId } = await order(customer, 'pro-perpetual') as { orderId: string };
    let posts = 0;
    const account = randomUUID();
    const provider = slickPay({ bearer: 'transport-fictif', account, contact: randomUUID() }, async (url, init) => {
      if (init?.method === 'GET') {
        const id = new URL(String(url)).pathname.split('/').at(-1);
        return Response.json({ success: 1, completed: 1, data: { id, account,
          note: id === 'FACTURE-COURANTE' ? orderId : randomUUID(),
          currency: 'DZD', amount: 250000, paid_amount: 250000, payment_status: 'paid' } });
      }
      assert.equal(JSON.parse(String(init?.body)).amount, 250000);
      if (++posts === 1) return Response.json({}, { status: 401 });
      throw new Error('Interruption fictive');
    });
    const input = { orderId, customer, returnUrl: 'https://recette.example.invalid' };
    await assert.rejects(startSlickPay(pool, provider, input), /SLICKPAY_REQUEST_REFUSED/);
    await assert.rejects(startSlickPay(pool, provider, input), /SLICKPAY_RECONCILIATION_REQUIRED/);
    await assert.rejects(startSlickPay(pool, provider, input), /SLICKPAY_RECONCILIATION_REQUIRED/);
    assert.equal(posts, 2);
    assert.equal((await customerHistory(pool, customer)).titles.length, 0);
    await assert.rejects(reconcileSlickPay(pool, provider, { orderId, customer }), /SLICKPAY_RECONCILIATION_REQUIRED/);
    assert.equal(await reconcileSlickPay(pool, provider, { orderId, operator, foundInvoice: 'AUTRE-FACTURE' }), 'review');
    assert.equal(await reconcileSlickPay(pool, provider, { orderId, operator, foundInvoice: 'FACTURE-COURANTE' }), 'confirmed');
    assert.equal((await customerHistory(pool, customer)).titles[0]?.term, 'perpetual');
  });

  await t.test('passage de Pro à l’édition gratuite : possible pour une association, jamais pour un CSA', async () => {
    const owner = await register('Association fictive Qui Change', 'W16-999', 'change@example.invalid');
    await pay(((await order(owner, 'pro-annual')) as { orderId: string }).orderId);
    assert.ok(await free(owner));
    const club = await register('CSA fictif du Papier', 'W16-111', 'club@example.invalid', 'csa-unisport');
    await assert.rejects(free(club), /OFFER_NOT_ELIGIBLE/);
  });

  await t.test('continuité : une licence suspendue ou révoquée reste exclue', async () => {
    const owner = await register('Association fictive Permanente', undefined, 'permanente@example.invalid');
    const bought = await pay(((await order(owner, 'pro-perpetual')) as { orderId: string }).orderId);
    await suspendTitle(pool, { titleId: bought.titleId, operator, reason });
    assert.ok((await continuityExport(pool)).excludedTitles.includes(bought.titleId));
  });
});
