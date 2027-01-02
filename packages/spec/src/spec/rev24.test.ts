/**
 * The shape of revision 24 that a test of the document can hold: the new request member is closed, what an approval
 * carries names the original and no roles, and the refusal is a problem of its own.
 */
import { describe, expect, it } from 'vitest';

import { loadCommittedDocument } from './testing.js';

type Node = Record<string, unknown>;

const document = loadCommittedDocument();
const components = document.components as Node;
const schemas = components.schemas as Record<string, Node>;
const properties = (name: string): Record<string, Node> =>
  schemas[name]?.properties as Record<string, Node>;

describe('rev 24: undo_of', () => {
  it('is an optional closed member of the request, naming the original and, optionally, roles', () => {
    expect(schemas.CreateApprovalRequest?.required).toEqual(['action', 'continuation']);
    expect(properties('CreateApprovalRequest').undo_of?.$ref).toBe(
      '#/components/schemas/UndoOfRequest'
    );
    expect(schemas.UndoOfRequest).toMatchObject({
      additionalProperties: false,
      required: ['approval_id'],
    });
    expect(Object.keys(properties('UndoOfRequest'))).toEqual(['approval_id', 'requester_roles']);
  });

  it('is on an approval as the id of the original alone, and on no other request', () => {
    expect(schemas.Approval?.required).not.toContain('undo_of');
    expect(Object.keys(properties('UndoOf'))).toEqual(['approval_id']);
    expect(properties('DecisionRequest').undo_of).toBeUndefined();
  });

  it('is refused with a problem type of its own on POST /v1/approvals', () => {
    const responses = components.responses as Record<string, Node>;
    expect(responses.UnprocessableCreateApproval?.['x-noblecloak-problem-types']).toContain(
      'undo_refused'
    );
    expect((document.info as Node)['x-noblecloak-problem-types']).toHaveProperty('undo_refused');
  });
});
