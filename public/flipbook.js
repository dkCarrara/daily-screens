function escapeHtml(str) {
  return (str == null ? '' : String(str)).replace(/[&<>"']/g, function (m) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m];
  });
}

function renderResume(c) {
  const metaParts = [c.location, c.email, c.phone, c.source].filter(Boolean).map(escapeHtml);
  const roleLine =
    c.title && c.company
      ? '<p class="resume-role">' +
        escapeHtml(c.title && c.company ? c.title + ' @ ' + c.company : '') +
        '</p>'
      : '';

  if (c.noResumeOnFile) {
    return (
      '<div class="resume">' +
      '<div class="resume-head">' +
      '<h2>' +
      escapeHtml(c.name) +
      '</h2>' +
      roleLine +
      '<p class="resume-meta">' +
      metaParts.join(' · ') +
      '</p>' +
      '</div>' +
      '<div class="no-resume-card">' +
      '<div class="no-resume-title">No résumé on file in Ashby</div>' +
      '<p class="no-resume-note">' +
      escapeHtml(
        c.referralNote || 'No background details have been added for this candidate yet.',
      ) +
      '</p>' +
      '</div>' +
      '</div>'
    );
  }

  const expHtml = c.experience
    .map(function (job) {
      const companyLine =
        escapeHtml(job.company) +
        (job.location ? ' · ' + escapeHtml(job.location) : '') +
        (job.note ? ' <span class="job-note">— ' + escapeHtml(job.note) + '</span>' : '');
      const bullets =
        job.bullets && job.bullets.length
          ? '<ul class="job-bullets">' +
            job.bullets
              .map(function (b) {
                return '<li>' + escapeHtml(b) + '</li>';
              })
              .join('') +
            '</ul>'
          : '';
      return (
        '<div class="job">' +
        '<div class="job-head"><span class="job-title">' +
        escapeHtml(job.title) +
        '</span><span class="job-dates">' +
        escapeHtml(job.dates) +
        '</span></div>' +
        '<div class="job-company">' +
        companyLine +
        '</div>' +
        bullets +
        '</div>'
      );
    })
    .join('');

  const eduHtml = c.education
    .map(function (ed) {
      return (
        '<div class="edu"><span class="edu-school">' +
        escapeHtml(ed.school) +
        '</span>' +
        (ed.degree ? '<span>' + escapeHtml(ed.degree) + '</span>' : '') +
        (ed.dates ? '<span>' + escapeHtml(ed.dates) + '</span>' : '') +
        '</div>'
      );
    })
    .join('');

  const skillsBlock =
    c.skills && c.skills.length
      ? '<div class="resume-section"><h3>Skills</h3><div class="chips">' +
        c.skills
          .map(function (s) {
            return '<span class="chip">' + escapeHtml(s) + '</span>';
          })
          .join('') +
        '</div></div>'
      : '';

  return (
    '<div class="resume">' +
    '<div class="resume-head">' +
    '<h2>' +
    escapeHtml(c.name) +
    '</h2>' +
    roleLine +
    '<p class="resume-meta">' +
    metaParts.join(' · ') +
    '</p>' +
    '</div>' +
    (c.summary ? '<p class="resume-summary">' + escapeHtml(c.summary) + '</p>' : '') +
    '<div class="resume-section"><h3>Experience</h3>' +
    expHtml +
    '</div>' +
    '<div class="resume-section"><h3>Education</h3>' +
    eduHtml +
    '</div>' +
    skillsBlock +
    (c.extra ? '<p class="resume-extra">' + escapeHtml(c.extra) + '</p>' : '') +
    '</div>'
  );
}

function renderLinkedIn(c) {
  const note =
    c.linkedinSource === 'search'
      ? '<p class="li-note">Matched by name + employer via search, not pulled directly from Ashby — worth a glance before you click, just in case.</p>'
      : '';
  return (
    '<div class="linkedin-card">' +
    '<div class="li-badge">in</div>' +
    '<h2>' +
    escapeHtml(c.name) +
    '</h2>' +
    '<p class="li-role">' +
    escapeHtml(c.title && c.company ? c.title + ' @ ' + c.company : '') +
    '</p>' +
    note +
    '<a class="li-button" href="' +
    escapeHtml(c.linkedin) +
    '" target="_blank" rel="noopener">Open ' +
    escapeHtml(c.firstName) +
    "'s LinkedIn ↗</a>" +
    '</div>'
  );
}

export { escapeHtml, renderResume, renderLinkedIn };
