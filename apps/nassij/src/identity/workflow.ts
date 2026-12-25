import { RequestError } from '../../../../packages/shared/src/runtime.ts';

export type WorkflowState = 'submitted' | 'needs-info' | 'rejected' | 'approved' | 'applied';
type Transition = 'resubmit' | 'request-info' | 'reject' | 'approve' | 'apply';
const machine: Record<WorkflowState, Partial<Record<Transition, WorkflowState>>> = {
  submitted: { 'request-info': 'needs-info', reject: 'rejected', approve: 'approved' },
  'needs-info': { resubmit: 'submitted', reject: 'rejected' },
  approved: { 'request-info': 'needs-info', reject: 'rejected', apply: 'applied' },
  rejected: {},
  applied: {},
};

export function transitionRequest(version: number, state: WorkflowState, action: Transition) {
  const destination = version === 1 ? machine[state][action] : undefined;
  if (!destination) throw new RequestError(409, 'REQUEST_STATE_CONFLICT');
  return destination;
}
