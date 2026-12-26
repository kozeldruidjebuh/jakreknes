// The server owns counts, unlock times and results. A signature always
// refers to a particular definition, selected item or immutable claim.
const id = (value) => {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value))
    throw new TypeError('Invalid identifier');
  return value.toLowerCase();
};

export function progressCommand(action, fields, request = crypto.randomUUID()) {
  if (fields.signed !== true) throw new TypeError('Signature required');
  const data = { request: id(request), signed: true };
  if (action === 'manual') {
    const { tree, node } = fields;
    const current = tree.items.find((row) => row.id === node.id);
    if (
      !current?.manual ||
      current.state !== 'open' ||
      current.version !== node.version ||
      !Number.isSafeInteger(node.version) ||
      node.version < 1
    )
      throw new TypeError('Manual goal unavailable');
    data.tree = id(tree.tree);
    data.node = id(node.id);
    data.version = node.version;
  } else if (action === 'participation') {
    const { occurrence, key, participant } = fields;
    if (
      occurrence.status !== 'verified' ||
      typeof key !== 'string' ||
      !occurrence.selected.includes(key) ||
      !participant
    )
      throw new TypeError('Select a verified item and participant');
    data.occurrence = id(occurrence.id);
    data.key = key;
    data.participant = participant;
  } else {
    const { claim } = fields;
    if (
      !['confirm', 'reject', 'withdraw'].includes(action) ||
      claim?.decision !== null ||
      claim.mine !== (action === 'withdraw')
    )
      throw new TypeError('Decision unavailable');
    data.id = id(claim.id);
  }
  return { p_action: action, p_data: data };
}

export function createProgress(rpc) {
  const read = (p_action, p_data) => rpc('progress', { p_action, p_data });
  return {
    tree: (tree) => read('tree', { tree: id(tree) }),
    claim: (value) => read('claim', { id: id(value) }),
    participants: (occurrence) => read('participants', { occurrence: id(occurrence) }),
    prepare(...args) {
      const command = structuredClone(progressCommand(...args));
      return () => rpc('progress', structuredClone(command));
    },
  };
}
