/**
 * `usePolicyEditor`: binds the editor of one policy, held by the store behind `usePolicies`, to React with
 * `useSyncExternalStore`. The hook imports no CSS and no component. The editor reads the policy and its versions on
 * its first subscriber; it shares the store's capabilities, its read-only state and its list (to name the policy a 409
 * names).
 */
import { useCallback, useMemo, useSyncExternalStore } from 'react';

import { isEditablePolicy } from './permissions-parse.js';
import type {
  AuthoringState,
  PoliciesController,
  PolicyEditorController,
  PolicyEditorStore,
} from './permissions-types.js';

const NOT_EDITABLE: AuthoringState = Object.freeze({
  readOnly: true,
  reason: 'not_editable',
  canPublish: false,
  canRetire: false,
});

/** The editor of policy `id`: its versions, a working copy, save and publish. */
export function usePolicyEditor(policies: PoliciesController, id: string): PolicyEditorController {
  const { editor: editorOf, authoring: authoringHere } = policies;
  const editor: PolicyEditorStore = useMemo(() => editorOf(id), [editorOf, id]);
  const subscribe = useCallback((listener: () => void) => editor.subscribe(listener), [editor]);
  const getSnapshot = useCallback(() => editor.getSnapshot(), [editor]);
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  // A policy of a kind the module does not write, or that is not the organisation's (rev 23), is read-only whoever reads
  // it: nothing of it is offered for a change.
  const editable = snapshot.current === undefined || isEditablePolicy(snapshot.current);
  const authoring = useMemo<AuthoringState>(
    () => (editable || authoringHere.readOnly ? authoringHere : NOT_EDITABLE),
    [editable, authoringHere]
  );

  const reload = useCallback(() => editor.reload(), [editor]);
  const edit = useCallback<PolicyEditorStore['edit']>(
    (patch) => {
      editor.edit(patch);
    },
    [editor]
  );
  const setMode = useCallback<PolicyEditorStore['setMode']>(
    (mode) => {
      editor.setMode(mode);
    },
    [editor]
  );
  const setCondition = useCallback<PolicyEditorStore['setCondition']>(
    (field, value) => {
      editor.setCondition(field, value);
    },
    [editor]
  );
  const setRules = useCallback<PolicyEditorStore['setRules']>(
    (rules) => {
      editor.setRules(rules);
    },
    [editor]
  );
  const setApprovers = useCallback<PolicyEditorStore['setApprovers']>(
    (approvers) => {
      editor.setApprovers(approvers);
    },
    [editor]
  );
  const setExclude = useCallback<PolicyEditorStore['setExclude']>(
    (exclude) => {
      editor.setExclude(exclude);
    },
    [editor]
  );
  const setApprovalsNeeded = useCallback<PolicyEditorStore['setApprovalsNeeded']>(
    (count) => {
      editor.setApprovalsNeeded(count);
    },
    [editor]
  );
  const save = useCallback(() => editor.save(), [editor]);
  const publish = useCallback(() => editor.publish(), [editor]);

  return useMemo(
    () => ({
      ...snapshot,
      authoring,
      reload,
      edit,
      setMode,
      setCondition,
      setRules,
      setApprovers,
      setExclude,
      setApprovalsNeeded,
      save,
      publish,
    }),
    [
      snapshot,
      authoring,
      reload,
      edit,
      setMode,
      setCondition,
      setRules,
      setApprovers,
      setExclude,
      setApprovalsNeeded,
      save,
      publish,
    ]
  );
}
