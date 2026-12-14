// One status per screen, in the order a screen moves through them.
// Older data kept two extra true/false flags (final, fillCompleted) beside the status;
// statusOf folds them in so they can never contradict it.
export const STATUSES = ['Scheduled', 'Screened', 'Drafted', 'Final', 'Filled', 'In Ashby'];

export const rank = status => STATUSES.indexOf(status);

export function statusOf(c) {
  const stored = STATUSES.includes(c.status) ? c.status : '';
  if (stored === 'In Ashby') return stored;
  if (c.fillCompleted && rank(stored) < rank('Filled')) return 'Filled';
  if (c.final && rank(stored) < rank('Final')) return 'Final';
  if (stored) return stored;
  return (c.writeup || '').trim() ? 'Drafted' : 'Scheduled';
}

// Every status change goes through here. Returns the patch to save, or throws a plain message.
export function changeStatus(c, to) {
  const from = statusOf(c);
  const hasWriteup = !!(c.writeup || '').trim();
  const ok = {
    Screened: rank(from) <= rank('Screened'),
    Drafted: hasWriteup && from !== 'In Ashby',
    Final: hasWriteup && rank(from) <= rank('Final'),
    Filled: hasWriteup && from !== 'In Ashby',
    'In Ashby': from === 'Filled' || from === 'In Ashby',
  }[to];
  if (!ok) {
    const why = {
      Final: 'A draft is needed to mark final.',
      'In Ashby': 'Fill the form before marking it submitted.',
    }[to];
    throw Object.assign(new Error(why || `Can't move this screen from ${from} to ${to}.`), {
      status: 400,
    });
  }
  // Clearing the old flags means the stored status is the only source of truth.
  return { status: to, final: undefined, fillCompleted: undefined };
}
