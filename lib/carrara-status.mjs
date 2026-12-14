/* The truth about one screen's record in Carrara's Ashby, in one place, so every page says the same thing.
   Built only from what was really saved (candidate id, application id, last error), never from "it probably worked". */
export function carraraStatus(c, job, enabled) {
  if (!enabled || c.fictional) return { state: 'off', text: '', retry: false };
  const target = job?.carraraJob;
  if (c.carraraCandidateId && c.carraraApplicationId)
    return {
      state: 'attached',
      text: `In Carrara, on the "${c.carraraJob || target?.title || 'matched'}" job.`,
      retry: false,
    };
  if (c.carraraCandidateId) {
    if (!target)
      return {
        state: 'no-job-match',
        text: `In Carrara as a candidate, but with no application: ${c.role ? `"${c.role}"` : 'this role'} isn't matched to a Carrara job. In Settings, open the job and pick its Carrara job. If it isn't in Carrara's Ashby, create it there first, named like "[${c.client}] ${c.role || 'Title'}".`,
        retry: false,
      };
    return {
      state: 'not-attached',
      text: `In Carrara, but NOT attached to the "${target.title}" job yet.${c.carraraError ? ' ' + c.carraraError : ''}`,
      retry: true,
    };
  }
  return {
    state: c.carraraError ? 'error' : 'not-added',
    text: c.carraraError ? `Not added to Carrara: ${c.carraraError}` : 'Not added to Carrara yet.',
    retry: true,
  };
}
