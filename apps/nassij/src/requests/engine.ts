// ED-017: transversal request catalog, configurable multi-step circuits, attachments and immutable history.
import { createHash, randomUUID } from 'node:crypto';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { transaction } from '../../../../packages/shared/src/database.ts';
import { RequestError } from '../../../../packages/shared/src/runtime.ts';
import { scanUploads, sniff } from '../activities/public.ts';
import type { AssociationConfig } from '../config.ts';
import { quotaBytes } from '../configuration/settings.ts';
import { coversOrgan, individualActor, liveGrants, reference } from '../identity/access.ts';
import type { Permission } from '../identity/access.ts';
import { journalIdentity, requireFeature, requireMutationContext, requireSecurityContext } from '../identity/context.ts';
import { transitionRequest } from '../identity/workflow.ts';
import type { WorkflowState } from '../identity/workflow.ts';

export const stepPermissions = [
  'people.manage', 'membership.manage', 'activities.manage', 'governance.manage', 'finance.record', 'finance.approve',
] as const satisfies readonly Permission[];

const stepSchema = z.strictObject({
  code: z.string().trim().regex(/^[a-z0-9][a-z0-9-]{0,29}$/),
  labelFr: z.string().trim().min(1).max(80),
  labelAr: z.string().trim().min(1).max(80),
  permission: z.enum(stepPermissions),
});
type WorkflowStep = z.infer<typeof stepSchema>;

const catalogCommands = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('catalog.create'),
    code: z.string().trim().regex(/^[a-z0-9][a-z0-9-]{0,39}$/),
    labelFr: z.string().trim().min(1).max(120),
    labelAr: z.string().trim().min(1).max(120),
    descriptionFr: z.string().trim().max(300).default(''),
    descriptionAr: z.string().trim().max(300).default(''),
    steps: z.array(stepSchema).min(1).max(5),
    attachmentRequired: z.boolean().default(false),
    reference,
  }),
  z.strictObject({ action: z.literal('catalog.toggle'), catalogId: z.uuid(), active: z.boolean(), reference }),
]);

const requestCommands = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('request.submit'),
    catalogId: z.uuid(),
    title: z.string().trim().min(1).max(160),
    details: z.string().trim().min(1).max(2000),
  }),
  z.strictObject({
    action: z.literal('request.resubmit'),
    requestId: z.uuid(),
    details: z.string().trim().min(1).max(2000),
    note: z.string().trim().max(500).default(''),
  }),
  z.strictObject({
    action: z.literal('request.request-info'),
    requestId: z.uuid(),
    note: z.string().trim().min(1).max(500),
  }),
  z.strictObject({
    action: z.literal('request.approve-step'),
    requestId: z.uuid(),
    note: z.string().trim().max(500).default(''),
    reference,
  }),
  z.strictObject({
    action: z.literal('request.reject'),
    requestId: z.uuid(),
    note: z.string().trim().min(1).max(500),
    reference,
  }),
]);

type CatalogRow = RowDataPacket & {
  id: string; code: string; label_fr: string; label_ar: string; description_fr: string; description_ar: string;
  steps_json: string | WorkflowStep[]; attachment_required: number; active: number; reference: string;
};
type RequestRow = RowDataPacket & {
  id: string; catalog_id: string; requester_account_id: string; requester_name: string;
  title: string; details: string; state: Exclude<WorkflowState, 'applied'>;
  current_step: number; total_steps: number; reference: string | null; created_at: string; updated_at: string;
};
type EventRow = RowDataPacket & {
  id: string; request_id: string; step_index: number; action: string; actor_account_id: string;
  note: string; reference: string | null; recorded_at: string;
};
type FileRow = RowDataPacket & {
  id: string; request_id: string; mime: string; size: number; sha256: string; uploaded_at: string;
};

const parseSteps = (raw: string | WorkflowStep[]) => (typeof raw === 'string' ? JSON.parse(raw) : raw) as WorkflowStep[];
const perRequest = 5;

export async function operateRequestCatalog(
  pool: Pool, config: AssociationConfig, session: string | undefined, input: unknown,
) {
  const parsed = catalogCommands.safeParse(input);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  const command = parsed.data;
  return transaction(pool, async (db) => {
    const context = await requireMutationContext(db, config);
    const actor = await individualActor(db, session);
    if (!coversOrgan(await liveGrants(db, actor.personId), 'governance.manage')) {
      throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    }
    requireFeature(context, 'ED-017');
    if (command.action === 'catalog.create') {
      const codes = command.steps.map((s) => s.code);
      if (new Set(codes).size !== codes.length) throw new RequestError(422, 'INVALID_INPUT');
      const [dup] = await db.execute<RowDataPacket[]>(
        'SELECT id FROM request_catalog WHERE organisation_id=? AND code=?', [context.organisationId, command.code]);
      if (dup.length) throw new RequestError(409, 'ALREADY_EXISTS');
      const id = randomUUID();
      await db.execute(
        `INSERT INTO request_catalog (id,organisation_id,code,label_fr,label_ar,description_fr,description_ar,
          steps_json,attachment_required,active,reference,created_by) VALUES (?,?,?,?,?,?,?,?,?,1,?,?)`,
        [id, context.organisationId, command.code, command.labelFr, command.labelAr, command.descriptionFr,
          command.descriptionAr, JSON.stringify(command.steps), command.attachmentRequired ? 1 : 0,
          command.reference, actor.accountId]);
      await journalIdentity(db, context, { actor: actor.accountId, action: 'requests.catalog.create', subject: id,
        reference: command.reference });
      return { id };
    }
    const [existing] = await db.execute<RowDataPacket[]>(
      'SELECT id FROM request_catalog WHERE id=? AND organisation_id=? FOR UPDATE', [command.catalogId, context.organisationId]);
    if (!existing.length) throw new RequestError(404, 'NOT_FOUND');
    await db.execute('UPDATE request_catalog SET active=? WHERE id=?', [command.active ? 1 : 0, command.catalogId]);
    await journalIdentity(db, context, { actor: actor.accountId, action: 'requests.catalog.toggle', subject: command.catalogId,
      reference: command.reference });
    return { id: command.catalogId };
  });
}

export async function operateWorkflowRequest(
  pool: Pool, config: AssociationConfig, session: string | undefined, input: unknown,
) {
  const parsed = requestCommands.safeParse(input);
  if (!parsed.success) throw new RequestError(422, 'INVALID_INPUT');
  const command = parsed.data;
  return transaction(pool, async (db) => {
    const context = await requireMutationContext(db, config);
    const actor = await individualActor(db, session);
    const grants = await liveGrants(db, actor.personId);
    requireFeature(context, 'ED-017');

    if (command.action === 'request.submit') {
      const [catalogs] = await db.execute<CatalogRow[]>(
        'SELECT * FROM request_catalog WHERE id=? AND organisation_id=? AND active=1',
        [command.catalogId, context.organisationId]);
      const catalog = catalogs[0];
      if (!catalog) throw new RequestError(404, 'NOT_FOUND');
      const steps = parseSteps(catalog.steps_json);
      const id = randomUUID();
      await db.execute(
        `INSERT INTO workflow_request (id,organisation_id,catalog_id,requester_account_id,title,details,state,
          current_step,total_steps) VALUES (?,?,?,?,?,?,'submitted',0,?)`,
        [id, context.organisationId, catalog.id, actor.accountId, command.title, command.details, steps.length]);
      await db.execute(
        `INSERT INTO workflow_request_event (id,request_id,step_index,action,actor_account_id,note)
         VALUES (?,?,0,'submit',?,'')`, [randomUUID(), id, actor.accountId]);
      await journalIdentity(db, context, { actor: actor.accountId, action: 'requests.submit', subject: id });
      return { id };
    }

    const [rows] = await db.execute<(RowDataPacket & {
      id: string; catalog_id: string; requester_account_id: string; state: Exclude<WorkflowState, 'applied'>;
      current_step: number; total_steps: number; steps_json: string | WorkflowStep[]; attachment_required: number;
    })[]>(
      `SELECT r.id,r.catalog_id,r.requester_account_id,r.state,r.current_step,r.total_steps,c.steps_json,c.attachment_required
       FROM workflow_request r JOIN request_catalog c ON c.id=r.catalog_id
       WHERE r.id=? AND r.organisation_id=? FOR UPDATE`, [command.requestId, context.organisationId]);
    const item = rows[0];
    if (!item) throw new RequestError(404, 'NOT_FOUND');
    const steps = parseSteps(item.steps_json);

    if (command.action === 'request.resubmit') {
      if (item.requester_account_id !== actor.accountId) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
      const next = transitionRequest(1, item.state, 'resubmit');
      await db.execute('UPDATE workflow_request SET details=?,state=?,updated_at=UTC_TIMESTAMP(3) WHERE id=?',
        [command.details, next, item.id]);
      await db.execute(
        `INSERT INTO workflow_request_event (id,request_id,step_index,action,actor_account_id,note)
         VALUES (?,?,?,'resubmit',?,?)`, [randomUUID(), item.id, item.current_step, actor.accountId, command.note]);
      await journalIdentity(db, context, { actor: actor.accountId, action: 'requests.resubmit', subject: item.id });
      return { id: item.id, state: next, currentStep: item.current_step };
    }

    // Decision actions: require current step permission and forbid self-approval.
    const step = steps[item.current_step];
    if (!step) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
    if (!coversOrgan(grants, step.permission)) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    if (item.requester_account_id === actor.accountId) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');

    if (command.action === 'request.request-info') {
      const next = transitionRequest(1, item.state, 'request-info');
      await db.execute('UPDATE workflow_request SET state=?,updated_at=UTC_TIMESTAMP(3) WHERE id=?', [next, item.id]);
      await db.execute(
        `INSERT INTO workflow_request_event (id,request_id,step_index,action,actor_account_id,note)
         VALUES (?,?,?,'request-info',?,?)`, [randomUUID(), item.id, item.current_step, actor.accountId, command.note]);
      await journalIdentity(db, context, { actor: actor.accountId, action: 'requests.request-info', subject: item.id });
      return { id: item.id, state: next, currentStep: item.current_step };
    }

    if (command.action === 'request.reject') {
      const next = transitionRequest(1, item.state, 'reject');
      await db.execute('UPDATE workflow_request SET state=?,reference=?,updated_at=UTC_TIMESTAMP(3) WHERE id=?',
        [next, command.reference, item.id]);
      await db.execute(
        `INSERT INTO workflow_request_event (id,request_id,step_index,action,actor_account_id,note,reference)
         VALUES (?,?,?,'reject',?,?,?)`,
        [randomUUID(), item.id, item.current_step, actor.accountId, command.note, command.reference]);
      await journalIdentity(db, context, { actor: actor.accountId, action: 'requests.reject', subject: item.id,
        reference: command.reference });
      return { id: item.id, state: next, currentStep: item.current_step };
    }

    // approve-step: enforce separation of duties across steps and required attachments.
    transitionRequest(1, item.state, 'approve');
    const [prior] = await db.execute<RowDataPacket[]>(
      `SELECT id FROM workflow_request_event WHERE request_id=? AND action='approve-step' AND actor_account_id=? LIMIT 1`,
      [item.id, actor.accountId]);
    if (prior.length) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    if (item.attachment_required) {
      const [files] = await db.execute<RowDataPacket[]>(
        'SELECT id FROM workflow_request_file WHERE request_id=? LIMIT 1', [item.id]);
      if (!files.length) throw new RequestError(409, 'DOCUMENT_MISSING');
    }
    const nextStep = item.current_step + 1;
    const done = nextStep >= item.total_steps;
    const nextState: Exclude<WorkflowState, 'applied'> = done ? 'approved' : 'submitted';
    await db.execute(
      'UPDATE workflow_request SET current_step=?,state=?,reference=?,updated_at=UTC_TIMESTAMP(3) WHERE id=?',
      [nextStep, nextState, command.reference, item.id]);
    await db.execute(
      `INSERT INTO workflow_request_event (id,request_id,step_index,action,actor_account_id,note,reference)
       VALUES (?,?,?,'approve-step',?,?,?)`,
      [randomUUID(), item.id, item.current_step, actor.accountId, command.note, command.reference]);
    await journalIdentity(db, context, { actor: actor.accountId, action: 'requests.approve-step', subject: item.id,
      reference: command.reference });
    return { id: item.id, state: nextState, currentStep: nextStep };
  });
}

export async function attachRequestFile(
  pool: Pool, config: AssociationConfig, requestId: string, data: Buffer, session: string | undefined,
) {
  await scanUploads(config, [{ code: 'request', data }]);
  return transaction(pool, async (db) => {
    const context = await requireMutationContext(db, config);
    const actor = await individualActor(db, session);
    const grants = await liveGrants(db, actor.personId);
    requireFeature(context, 'ED-017');
    const [rows] = await db.execute<(RowDataPacket & { id: string; requester_account_id: string; state: string; steps_json: string | WorkflowStep[] })[]>(
      `SELECT r.id,r.requester_account_id,r.state,c.steps_json FROM workflow_request r
       JOIN request_catalog c ON c.id=r.catalog_id WHERE r.id=? AND r.organisation_id=? FOR UPDATE`,
      [requestId, context.organisationId]);
    const item = rows[0];
    if (!item) throw new RequestError(404, 'NOT_FOUND');
    const steps = parseSteps(item.steps_json);
    const canReview = steps.some((s) => coversOrgan(grants, s.permission));
    if (item.requester_account_id !== actor.accountId && !canReview) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    if (item.state === 'approved' || item.state === 'rejected') throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
    const mime = sniff(data);
    const [used] = await db.execute<(RowDataPacket & { req: number; total: string })[]>(
      `SELECT (SELECT COUNT(*) FROM workflow_request_file WHERE request_id=?) AS req,
         (SELECT COALESCE(SUM(size),0) FROM workflow_request_file)+
         (SELECT COALESCE(SUM(size),0) FROM archive_file)+
         (SELECT COALESCE(SUM(size),0) FROM finance_document)+
         (SELECT COALESCE(SUM(size),0) FROM registration_document WHERE purged_at IS NULL)+
         (SELECT COALESCE(SUM(size),0) FROM site_media WHERE removed_at IS NULL) AS total`, [requestId]);
    if (Number(used[0]!.req) >= perRequest) throw new RequestError(409, 'DOCUMENT_LIMIT');
    if (Number(used[0]!.total) + data.length > (await quotaBytes(db, config, context.organisationId)).installation) {
      throw new RequestError(409, 'DOCUMENT_QUOTA');
    }
    const id = randomUUID();
    const sha256 = createHash('sha256').update(data).digest('hex');
    await db.execute(
      `INSERT INTO workflow_request_file (id,organisation_id,request_id,mime,size,sha256,content,account_id)
       VALUES (?,?,?,?,?,?,?,?)`,
      [id, context.organisationId, requestId, mime, data.length, sha256, data, actor.accountId]);
    await journalIdentity(db, context, { actor: actor.accountId, action: 'requests.file.add', subject: id });
    return { id, sha256 };
  });
}

export async function readRequestFile(
  pool: Pool, config: AssociationConfig, fileId: string, session: string | undefined,
) {
  return transaction(pool, async (db) => {
    const context = await requireSecurityContext(db, config);
    const actor = await individualActor(db, session);
    const grants = await liveGrants(db, actor.personId);
    const [rows] = await db.execute<(RowDataPacket & {
      mime: string; content: Buffer; requester_account_id: string; steps_json: string | WorkflowStep[];
    })[]>(
      `SELECT f.mime,f.content,r.requester_account_id,c.steps_json FROM workflow_request_file f
       JOIN workflow_request r ON r.id=f.request_id JOIN request_catalog c ON c.id=r.catalog_id
       WHERE f.id=? AND f.organisation_id=?`, [fileId, context.organisationId]);
    const file = rows[0];
    if (!file) throw new RequestError(404, 'NOT_FOUND');
    const canRead = file.requester_account_id === actor.accountId ||
      coversOrgan(grants, 'governance.manage') ||
      parseSteps(file.steps_json).some((s) => coversOrgan(grants, s.permission));
    if (!canRead) throw new RequestError(403, 'IDENTITY_ACCESS_DENIED');
    await journalIdentity(db, context, { actor: actor.accountId, action: 'requests.file.read', subject: fileId });
    return { mime: file.mime, content: file.content };
  });
}

export async function requestWorkspace(pool: Pool, config: AssociationConfig, session: string | undefined) {
  return transaction(pool, async (db) => {
    const context = await requireSecurityContext(db, config);
    const actor = await individualActor(db, session);
    const grants = await liveGrants(db, actor.personId);
    const canManageCatalog = coversOrgan(grants, 'governance.manage');
    const [catalogRows] = await db.execute<CatalogRow[]>(
      'SELECT * FROM request_catalog WHERE organisation_id=? ORDER BY active DESC,code LIMIT 100',
      [context.organisationId]);
    const catalog = catalogRows.map((row) => ({
      id: row.id, code: row.code, labelFr: row.label_fr, labelAr: row.label_ar,
      descriptionFr: row.description_fr, descriptionAr: row.description_ar,
      steps: parseSteps(row.steps_json), attachmentRequired: Boolean(row.attachment_required),
      active: Boolean(row.active), reference: row.reference,
    }));
    const byId = new Map(catalog.map((c) => [c.id, c]));
    const [allRequests] = await db.execute<RequestRow[]>(
      `SELECT r.*,a.display_name AS requester_name FROM workflow_request r JOIN account a ON a.id=r.requester_account_id
       WHERE r.organisation_id=? ORDER BY r.updated_at DESC,r.id LIMIT 300`, [context.organisationId]);
    const visible = allRequests.filter((r) => {
      if (r.requester_account_id === actor.accountId || canManageCatalog) return true;
      const cat = byId.get(r.catalog_id);
      return cat ? cat.steps.some((s) => coversOrgan(grants, s.permission)) : false;
    });
    const ids = visible.map((r) => r.id);
    const events = ids.length ? (await db.execute<EventRow[]>(
      `SELECT * FROM workflow_request_event WHERE request_id IN (${ids.map(() => '?').join(',')})
       ORDER BY recorded_at ASC,id LIMIT 1000`, ids))[0] : [];
    const files = ids.length ? (await db.execute<FileRow[]>(
      `SELECT id,request_id,mime,size,sha256,uploaded_at FROM workflow_request_file
       WHERE request_id IN (${ids.map(() => '?').join(',')}) ORDER BY uploaded_at DESC,id LIMIT 500`, ids))[0] : [];
    return {
      accountId: actor.accountId,
      canManageCatalog,
      catalog,
      requests: visible.map((r) => {
        const cat = byId.get(r.catalog_id);
        const step = cat?.steps[r.current_step];
        const canDecide = Boolean(step && r.state === 'submitted' && r.requester_account_id !== actor.accountId &&
          coversOrgan(grants, step.permission) &&
          !events.some((e) => e.request_id === r.id && e.action === 'approve-step' && e.actor_account_id === actor.accountId));
        return {
          ...r,
          catalog: cat ?? null,
          canDecide,
          canResubmit: r.state === 'needs-info' && r.requester_account_id === actor.accountId,
          events: events.filter((e) => e.request_id === r.id),
          files: files.filter((f) => f.request_id === r.id),
        };
      }),
    };
  });
}
