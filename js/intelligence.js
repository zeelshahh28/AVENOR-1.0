/* AVENOR Intelligence frontend. All provider credentials remain on the server. */
(() => {
  const root = document.documentElement;
  const themeButton = document.querySelector('.theme-toggle');
  const menuButton = document.querySelector('.menu-toggle');
  const nav = document.querySelector('.main-nav');
  const form = document.getElementById('investigation-form');
  const modeInputs = [...document.querySelectorAll('input[name="mode"]')];
  const aiOptions = document.getElementById('ai-options');
  const apiOptions = document.getElementById('api-options');
  const submitButton = document.getElementById('investigate-button');
  const errorBox = document.getElementById('form-error');
  const resultsPanel = document.getElementById('results-panel');
  const downloadButton = document.getElementById('download-report');
  let latestReport = null;
  let providerStatus = [];
  let sourceStatus = [];
  let HISTORY_KEY = 'avenor-investigation-history-v1';
  const HISTORY_LIMIT = 15;
  const selectedHistoryIds = new Set();
  let workspaceSyncTimer = null;
  let workspaceDatabaseEnabled = false;
  let workspaceSyncInProgress = false;

  function scheduleWorkspaceSync() {
    if (!workspaceDatabaseEnabled) return;
    clearTimeout(workspaceSyncTimer);
    workspaceSyncTimer = setTimeout(syncWorkspaceToServer, 450);
  }

  async function syncWorkspaceToServer() {
    if (!workspaceDatabaseEnabled || workspaceSyncInProgress) return;
    workspaceSyncInProgress = true;
    try {
      const response = await fetch('/api/workspace', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ history: readHistory(), cases: readCases() })
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.error || 'Workspace database sync failed.');
      }
      const status = document.getElementById('workspace-storage-status');
      if (status) status.textContent = 'PostgreSQL · Saved';
    } catch (error) {
      const status = document.getElementById('workspace-storage-status');
      if (status) status.textContent = 'PostgreSQL · Sync issue (browser copy retained)';
      console.warn('AVENOR workspace sync:', error.message);
    } finally { workspaceSyncInProgress = false; }
  }

  async function initializeWorkspaceStorage() {
    const status = document.getElementById('workspace-storage-status');
    try {
      const response = await fetch('/api/workspace');
      if (!response.ok) throw new Error('Workspace storage status unavailable.');
      const remote = await response.json();
      if (remote.userKey) {
        // Never reuse one browser's investigation data across different signed-in accounts.
        HISTORY_KEY = `avenor-investigation-history-v1:${remote.userKey}`;
        CASES_KEY = `avenor-cases-v1:${remote.userKey}`;
      }
      workspaceDatabaseEnabled = remote.enabled === true;
      if (!workspaceDatabaseEnabled) {
        if (status) status.textContent = 'Browser-local storage';
        return;
      }
      const localHistory = readHistory();
      const localCases = readCases();
      const remoteHistory = Array.isArray(remote.history) ? remote.history : [];
      const remoteCases = Array.isArray(remote.cases) ? remote.cases : [];
      if (remoteHistory.length || remoteCases.length) {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(remoteHistory));
        localStorage.setItem(CASES_KEY, JSON.stringify(remoteCases));
      } else if (localHistory.length || localCases.length) {
        // First connection: migrate existing browser data into the empty database.
        await syncWorkspaceToServer();
      }
      if (status) status.textContent = 'PostgreSQL · Connected';
      renderHistory();
      renderCases();
    } catch (error) {
      if (status) status.textContent = 'Browser-local fallback · Database unavailable';
      console.warn('AVENOR workspace initialization:', error.message);
    }
  }

  const savedTheme = localStorage.getItem('avenor-theme') || 'dark';
  root.dataset.theme = savedTheme;
  const updateThemeLabel = () => { const label = themeButton?.querySelector('.theme-label'); if (label) label.textContent = root.dataset.theme === 'dark' ? 'Light mode' : 'Dark mode'; };
  updateThemeLabel();
  themeButton?.addEventListener('click', () => { root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark'; localStorage.setItem('avenor-theme', root.dataset.theme); updateThemeLabel(); });
  menuButton?.addEventListener('click', () => { const open = menuButton.getAttribute('aria-expanded') !== 'true'; menuButton.setAttribute('aria-expanded', String(open)); nav?.classList.toggle('nav-open', open); });

  function selectedMode() { return modeInputs.find(input => input.checked)?.value || 'combined'; }
  function updateMode() {
    const mode = selectedMode();
    aiOptions.hidden = mode === 'apis';
    apiOptions.hidden = mode === 'ai';
    submitButton.innerHTML = mode === 'ai' ? 'Analyse with AI <span>↗</span>' : mode === 'apis' ? 'Query external APIs <span>↗</span>' : 'Start combined investigation <span>↗</span>';
  }
  modeInputs.forEach(input => input.addEventListener('change', updateMode));
  updateMode();

  async function loadStatus() {
    const line = document.getElementById('service-status');
    try {
      const response = await fetch('/api/health');
      if (!response.ok) throw new Error('Backend is not responding.');
      const status = await response.json();
      providerStatus = status.aiProviders || [];
      sourceStatus = status.threatSources || [];
      (status.customAI || []).forEach(item => { const option=document.createElement('option'); option.value=`custom:${item.id}`; option.textContent=`${item.name} — Custom AI`; document.getElementById('ai-provider').append(option); });
      const sourceBox=form.querySelector('.source-options');
      (status.customAPIs || []).forEach(item => { const label=document.createElement('label'); const input=document.createElement('input'); input.type='checkbox'; input.name='sources'; input.value=`custom:${item.id}`; const span=document.createElement('span'); span.textContent=item.name; const small=document.createElement('small'); small.textContent='Custom API'; label.append(input,span,small); sourceBox.append(label); });
      const aiReady = providerStatus.filter(item => item.configured).length;
      const sourcesReady = sourceStatus.filter(item => item.configured).length;
      line.textContent = `${aiReady} of ${providerStatus.length} local AI runtimes online · ${sourcesReady} threat source(s) configured`;
      document.getElementById('ai-provider-hint').textContent = providerStatus.map(item => `${item.name}: ${item.configured ? 'online' : 'offline — start its local server'}`).join(' · ');
      sourceStatus.forEach(source => {
        const node = document.getElementById(`status-${source.id}`);
        if (node) node.textContent = source.configured ? 'Configured' : 'Not configured';
        const checkbox = form.querySelector(`input[value="${source.id}"]`);
        if (checkbox) checkbox.disabled = !source.configured;
      });
    } catch (error) {
      line.textContent = 'Backend not connected — start AVENOR with npm start.';
      document.getElementById('ai-provider-hint').textContent = 'Connect the backend and configure provider keys to enable AI analysis.';
      ['virustotal', 'abuseipdb', 'urlhaus', 'otx', 'shodan', 'threatfox', 'malwarebazaar', 'ripestat'].forEach(id => { const node = document.getElementById(`status-${id}`); if (node) node.textContent = 'Backend offline'; });
    }
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function renderSources(sources) {
    const target = document.getElementById('source-results');
    target.replaceChildren();
    if (!sources.length) return;
    target.appendChild(element('h3', 'result-section-title', 'External provider results'));
    sources.forEach(source => {
      const card = element('article', `source-result-card ${source.status === 'success' ? 'is-success' : 'is-unavailable'}`);
      const heading = element('div', 'source-result-heading');
      heading.append(element('strong', '', source.source), element('span', `result-status ${source.status}`, source.status === 'success' ? 'Response received' : 'Unavailable'));
      card.append(heading, element('p', 'source-summary', source.summary || 'No summary returned.'));
      if (source.checkedAt) card.appendChild(element('p', 'source-checked-at', `Checked ${new Date(source.checkedAt).toLocaleString()} · Source: ${source.source}`));
      if (source.data) {
        const pre = element('pre', 'source-json');
        pre.textContent = JSON.stringify(source.data, null, 2);
        card.appendChild(pre);
      }
      target.appendChild(card);
    });
  }

  function buildUnifiedAssessment(report) {
    const successful = (report.sources || []).filter(source => source.status === 'success');
    const unavailable = (report.sources || []).filter(source => source.status !== 'success');
    const vt = successful.find(source => source.source === 'VirusTotal')?.data;
    const abuse = successful.find(source => source.source === 'AbuseIPDB')?.data;
    const urlhaus = successful.find(source => source.source === 'URLhaus')?.data;
    const stats = vt?.lastAnalysisStats || {};
    const malicious = Number(stats.malicious || 0);
    const suspicious = Number(stats.suspicious || 0);
    const abuseScore = Number(abuse?.abuseConfidenceScore || 0);
    const urlhausListed = Boolean(urlhaus && (urlhaus.queryStatus === 'ok' || urlhaus.urlStatus === 'online' || urlhaus.threat));
    const signalProviders = [];
    if (malicious > 0 || suspicious > 0) signalProviders.push('VirusTotal');
    if (abuseScore > 0) signalProviders.push('AbuseIPDB');
    if (urlhausListed) signalProviders.push('URLhaus');
    const corroboration = signalProviders.length >= 3 ? 'Stronger cross-provider corroboration' : signalProviders.length === 2 ? 'Some cross-provider corroboration' : signalProviders.length === 1 ? 'Single-provider signal' : 'No positive signal identified';
    const corroborationNote = signalProviders.length === 1 ? 'Only one provider supplied a positive signal. Treat this as an investigative lead, not a confirmed verdict.' : signalProviders.length > 1 ? `${signalProviders.length} independent provider result(s) supplied positive signals. Confirm that the records refer to the same indicator and are current.` : 'No positive signal was identified in the supported fields. This does not establish that the indicator is benign.';

    let level = 'Insufficient evidence';
    let explanation = 'Not enough successful provider data was returned to form a useful assessment.';
    let tone = 'neutral';
    if (successful.length) {
      if (abuseScore >= 75 || malicious >= 10) {
        level = 'High-priority review'; tone = 'high';
        explanation = 'One or more providers returned strong risk signals. Review the evidence and validate it before taking action.';
      } else if (abuseScore >= 50 || malicious >= 5 || urlhausListed) {
        level = 'Elevated signals'; tone = 'warning';
        explanation = 'The available results contain signals that deserve further investigation. This is not a confirmed verdict.';
      } else if (malicious > 0 || suspicious > 0) {
        level = 'Mixed signals'; tone = 'warning';
        explanation = 'At least one detection signal was returned, while other available evidence may be lower or conflicting. Review the provider details.';
      } else if (abuse !== undefined || vt !== undefined || urlhaus !== undefined) {
        level = 'No strong malicious signals observed'; tone = 'low';
        explanation = 'The queried sources did not return strong malicious signals. This does not prove the indicator is safe.';
      }
    }

    const section = document.getElementById('unified-assessment');
    section.replaceChildren();
    section.hidden = false;
    const top = element('div', 'assessment-top');
    const heading = element('div', '');
    heading.append(element('p', 'eyebrow', 'UNIFIED INTELLIGENCE ASSESSMENT'), element('h3', '', level));
    top.append(heading, element('span', `assessment-badge ${tone}`, `${successful.length} source(s) returned data`));
    section.append(top, element('p', 'assessment-explanation', explanation));
    const corroborationBox = element('div', 'corroboration-panel');
    corroborationBox.append(element('strong', '', corroboration), element('p', '', corroborationNote), element('small', '', signalProviders.length ? `Positive signal sources: ${signalProviders.join(', ')}` : 'Positive signal sources: none identified in the fields AVENOR currently interprets.'));
    section.appendChild(corroborationBox);

    const evidence = element('div', 'assessment-evidence');
    evidence.appendChild(element('h4', '', 'Evidence collected'));
    const list = element('ul', 'assessment-list');
    if (vt) {
      list.appendChild(element('li', '', `VirusTotal: ${malicious} malicious, ${suspicious} suspicious, ${Number(stats.harmless || 0)} harmless and ${Number(stats.undetected || 0)} undetected engine results.`));
      if (vt.reputation !== null && vt.reputation !== undefined) list.appendChild(element('li', '', `VirusTotal community reputation score: ${vt.reputation}.`));
    }
    if (abuse) list.appendChild(element('li', '', `AbuseIPDB: abuse confidence ${abuseScore}%; ${Number(abuse.totalReports || 0)} reports in the returned record${abuse.countryCode ? `; country ${abuse.countryCode}` : ''}.`));
    if (urlhaus) list.appendChild(element('li', '', `URLhaus: query status ${urlhaus.queryStatus || 'not provided'}; URL status ${urlhaus.urlStatus || 'not provided'}; threat ${urlhaus.threat || 'not provided'}.`));
    if (!successful.length) list.appendChild(element('li', '', 'No external provider returned usable evidence.'));
    evidence.appendChild(list);
    section.appendChild(evidence);

    // Compact facts help an analyst understand the scope of the returned evidence.
    const totalEngines = ['malicious', 'suspicious', 'harmless', 'undetected', 'timeout']
      .reduce((sum, key) => sum + Number(stats[key] || 0), 0);
    const detectionText = vt && totalEngines
      ? `${malicious + suspicious} / ${totalEngines} engines flagged this indicator`
      : 'Not available';
    const sourceFacts = [
      ['Indicator type', report.indicator.type.toUpperCase()],
      ['Sources responding', `${successful.length} / ${(report.sources || []).length}`],
      ['VirusTotal detections', detectionText],
      ['AbuseIPDB confidence', abuse ? `${abuseScore}%` : 'Not available']
    ];
    const facts = element('div', 'assessment-facts');
    sourceFacts.forEach(([label, value]) => {
      const fact = element('div', 'assessment-fact');
      fact.append(element('span', '', label), element('strong', '', value));
      facts.appendChild(fact);
    });
    section.appendChild(facts);

    // Analyst notes are deterministic interpretations of returned fields, not another scan.
    const analystNotes = [];
    if (vt && totalEngines) {
      if (malicious + suspicious > 0) {
        analystNotes.push(`VirusTotal recorded ${malicious + suspicious} detection signal(s) across ${totalEngines} engine results. This is a reason to review the detection details, not proof that the indicator is malicious.`);
      } else {
        analystNotes.push(`VirusTotal returned no malicious or suspicious engine detections in ${totalEngines} results. This is not a guarantee of safety.`);
      }
    }
    if (abuse) {
      if (Number(abuse.totalReports || 0) > 0 && abuseScore === 0) {
        analystNotes.push(`AbuseIPDB reports ${Number(abuse.totalReports)} community report(s), while its abuse confidence score is 0%. Report volume and confidence are different fields; review report age and context before drawing a conclusion.`);
      } else {
        analystNotes.push(`AbuseIPDB returned an abuse confidence score of ${abuseScore}%${Number(abuse.totalReports || 0) ? ` and ${Number(abuse.totalReports)} report(s)` : ''}. Treat this as one provider's signal, not a standalone verdict.`);
      }
    }
    if (urlhaus) analystNotes.push('URLhaus returned a record for this query. Check the URL status, threat classification and date-added fields to understand whether it is current and relevant.');
    if (unavailable.length) analystNotes.push(`Because ${unavailable.map(source => source.source).join(', ')} did not return usable data, this assessment has incomplete provider coverage.`);
    if (!analystNotes.length) analystNotes.push('There is not enough provider evidence to produce a meaningful analyst interpretation. Configure and query supported sources, then review the results manually.');

    const notes = element('div', 'analyst-notes');
    notes.appendChild(element('h4', '', 'Analyst notes'));
    const notesList = element('ul', 'assessment-list');
    analystNotes.forEach(item => notesList.appendChild(element('li', '', item)));
    notes.appendChild(notesList);
    const recommendation = successful.length >= 2 && (malicious + suspicious > 0 || abuseScore > 0 || urlhausListed)
      ? 'Recommended action: Manually verify the provider findings and review the indicator in its operational context before blocking or escalating.'
      : successful.length
        ? 'Recommended action: Check the indicator against additional trusted sources and review its context before making a security decision.'
        : 'Recommended action: Retry after configuring at least one supported threat-intelligence provider.';
    notes.appendChild(element('p', 'analyst-recommendation', recommendation));
    section.appendChild(notes);

    const limitations = [];
    if (unavailable.length) limitations.push(`${unavailable.map(source => source.source).join(', ')} did not return usable data.`);
    if (report.indicator.type !== 'ip') limitations.push('Some providers support only specific indicator types; check each provider result for coverage.');
    limitations.push('These notes are generated from returned provider fields; AVENOR has not independently verified the indicator. Provider results can be incomplete, delayed or conflicting. A missing record or zero score is not proof that an indicator is safe.');
    const note = element('p', 'assessment-limitations', limitations.join(' '));
    section.appendChild(note);
    report.unifiedAssessment = { level, tone, explanation, corroboration, signalProviders, corroborationNote, facts: sourceFacts, evidence: [...list.children].map(item => item.textContent), analystNotes, recommendation, limitations };
  }

  function showReport(report, saveToHistory = true) {
    latestReport = report;
    resultsPanel.hidden = false;
    document.getElementById('results-title').textContent = `Investigation: ${report.indicator.value}`;
    document.getElementById('results-meta').textContent = `${report.indicator.type.toUpperCase()} · ${new Date(report.createdAt).toLocaleString()} · ${report.mode.toUpperCase()} MODE`;
    buildUnifiedAssessment(report);
    renderSources(report.sources || []);
    if (saveToHistory) saveHistory(report);
    const aiPanel = document.getElementById('ai-result');
    if (report.ai) {
      aiPanel.hidden = false;
      document.getElementById('ai-result-provider').textContent = report.ai.provider;
      document.getElementById('ai-result-model').textContent = report.ai.model;
      document.getElementById('ai-result-text').textContent = report.ai.text;
    } else aiPanel.hidden = true;
    document.getElementById('results-notice').textContent = report.notice || 'Results may be incomplete.';
    downloadButton.disabled = false;
    resultsPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function readHistory() {
    try {
      const saved = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
      return Array.isArray(saved) ? saved : [];
    } catch (_) { return []; }
  }

  function saveHistory(report) {
    const history = readHistory().filter(item => item.id !== report.id);
    const entry = { ...report, id: report.id || `${report.createdAt || Date.now()}-${report.indicator?.value || 'indicator'}` };
    history.unshift(entry);
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(0, HISTORY_LIMIT)));
    } catch (_) {
      // If a provider returned a very large payload, retain a compact copy instead.
      const compact = { ...entry, sources: (entry.sources || []).map(source => ({
        ...source,
        data: source.data ? { note: 'Detailed provider payload omitted from local history to save browser storage. Run a new investigation to retrieve it.' } : null
      })) };
      try { localStorage.setItem(HISTORY_KEY, JSON.stringify([compact, ...history].slice(0, HISTORY_LIMIT))); } catch (_) { /* history is optional */ }
    }
    scheduleWorkspaceSync();
    renderHistory();
    renderCases();
  }

  function assessmentKey(report) {
    const value = String(report.unifiedAssessment?.level || '').toLowerCase();
    if (!value) return 'insufficient';
    if (value.includes('high') || value.includes('priority')) return 'high';
    if (value.includes('elevated')) return 'elevated';
    if (value.includes('mixed')) return 'mixed';
    if (value.includes('low')) return 'low';
    return 'insufficient';
  }

  function renderDashboard() {
    const history = readHistory();
    const metrics = document.getElementById('dashboard-metrics');
    const empty = document.getElementById('dashboard-empty');
    if (!metrics) return;
    metrics.replaceChildren();
    const assessments = [
      ['High priority', 'high'], ['Elevated', 'elevated'], ['Mixed signals', 'mixed'],
      ['Low concern', 'low'], ['Insufficient', 'insufficient']
    ];
    const successFor = source => source.status === 'success' || (source.available === true && Boolean(source.data));
    const responding = history.reduce((sum, report) => sum + (report.sources || []).filter(successFor).length, 0);
    const included = history.reduce((sum, report) => sum + (report.sources || []).length, 0);
    const uniqueIndicators = new Set(history.map(report => `${report.indicator?.type || ''}:${String(report.indicator?.value || '').toLowerCase()}`)).size;
    const metricData = [
      ['Saved investigations', String(history.length)],
      ['Unique indicators', String(uniqueIndicators)],
      ['Provider responses', `${responding}/${included}`],
      ['Response share', included ? `${Math.round(responding / included * 100)}%` : '—']
    ];
    metricData.forEach(([label, value]) => {
      const card = element('div', 'dashboard-metric');
      card.append(element('span', '', label), element('strong', '', value));
      metrics.appendChild(card);
    });
    const renderBars = (targetId, rows) => {
      const target = document.getElementById(targetId);
      if (!target) return;
      target.replaceChildren();
      rows.forEach(row => {
        const line = element('div', 'dashboard-bar-row');
        const label = element('span', 'dashboard-bar-label', row.label);
        const track = element('div', 'dashboard-bar-track');
        const fill = element('span', `dashboard-bar-fill ${row.tone || ''}`);
        fill.style.width = `${row.max ? Math.round(row.value / row.max * 100) : 0}%`;
        track.appendChild(fill);
        line.append(label, track, element('strong', 'dashboard-bar-value', row.display ?? String(row.value)));
        target.appendChild(line);
      });
    };
    const counts = assessments.map(([label, key]) => ({ label, value: history.filter(report => assessmentKey(report) === key).length }));
    renderBars('assessment-chart', counts.map(row => ({ ...row, max: Math.max(1, history.length) })));
    const providerNames = ['VirusTotal', 'AbuseIPDB', 'URLhaus', 'AlienVault OTX', 'Shodan', 'ThreatFox', 'MalwareBazaar', 'RIPEstat'];
    const providerRows = providerNames.map(name => {
      const includedReports = history.filter(report => (report.sources || []).some(source => String(source.source || '').toLowerCase() === name.toLowerCase()));
      const successfulReports = includedReports.filter(report => (report.sources || []).some(source => String(source.source || '').toLowerCase() === name.toLowerCase() && successFor(source))).length;
      const rate = includedReports.length ? Math.round(successfulReports / includedReports.length * 100) : 0;
      return { label: name, value: rate, display: includedReports.length ? `${rate}% (${successfulReports}/${includedReports.length})` : 'No data', max: 100 };
    });
    renderBars('provider-chart', providerRows);
    const activityTarget = document.getElementById('activity-chart');
    if (activityTarget) {
      activityTarget.replaceChildren();
      const days = [];
      const today = new Date(); today.setHours(0, 0, 0, 0);
      for (let offset = 6; offset >= 0; offset--) {
        const day = new Date(today); day.setDate(today.getDate() - offset);
        const count = history.filter(report => { const date = new Date(report.createdAt || 0); return !Number.isNaN(date.getTime()) && date.toDateString() === day.toDateString(); }).length;
        days.push({ label: day.toLocaleDateString(undefined, { weekday: 'short' }), count });
      }
      const maxCount = Math.max(1, ...days.map(day => day.count));
      days.forEach(day => {
        const column = element('div', 'activity-column');
        const value = element('strong', '', String(day.count));
        const track = element('div', 'activity-track');
        const fill = element('span', 'activity-fill');
        fill.style.height = `${day.count ? Math.max(6, day.count / maxCount * 100) : 0}%`;
        track.appendChild(fill);
        column.append(value, track, element('span', '', day.label));
        activityTarget.appendChild(column);
      });
    }
    if (empty) empty.hidden = history.length > 0;
    document.querySelector('.dashboard-grid')?.toggleAttribute('hidden', history.length === 0);
  }

  function renderHistory() {
    renderDashboard();
    const list = document.getElementById('history-list');
    if (!list) return;
    list.replaceChildren();
    const history = readHistory();
    const clearButton = document.getElementById('clear-history');
    const exportButton = document.getElementById('export-history');
    if (clearButton) clearButton.disabled = history.length === 0;
    if (exportButton) exportButton.disabled = history.length === 0;
    for (const id of [...selectedHistoryIds]) {
      if (!history.some(report => report.id === id)) selectedHistoryIds.delete(id);
    }
    const compareButton = document.getElementById('compare-history');
    const selectionCount = document.getElementById('compare-selection-count');
    if (compareButton) compareButton.disabled = selectedHistoryIds.size !== 2;
    if (selectionCount) selectionCount.textContent = `${selectedHistoryIds.size} of 2 investigations selected`;
    const search = (document.getElementById('history-search')?.value || '').trim().toLowerCase();
    const filter = document.getElementById('history-filter')?.value || 'all';
    const filtered = history.filter(report => {
      const indicator = report.indicator || {};
      const haystack = `${indicator.value || ''} ${indicator.type || ''} ${report.mode || ''} ${report.unifiedAssessment?.level || ''}`.toLowerCase();
      return (!search || haystack.includes(search)) && (filter === 'all' || assessmentKey(report) === filter);
    });
    const count = document.getElementById('history-count');
    if (count) count.textContent = `Showing ${filtered.length} of ${history.length} saved investigations`;
    if (!history.length) {
      list.appendChild(element('p', 'history-empty', 'No investigations saved yet. Complete an investigation and it will appear here.'));
      return;
    }
    if (!filtered.length) {
      list.appendChild(element('p', 'history-empty', 'No saved investigations match your search or assessment filter.'));
      return;
    }
    filtered.forEach((report, index) => {
      const row = element('article', 'history-item');
      const details = element('div', 'history-item-details');
      const indicator = report.indicator || {};
      const assessment = report.unifiedAssessment?.level || (report.ai ? 'AI analysis available' : 'Provider results saved');
      details.append(
        element('strong', 'history-indicator', indicator.value || 'Unknown indicator'),
        element('span', 'history-meta', `${String(indicator.type || 'indicator').toUpperCase()} · ${new Date(report.createdAt || Date.now()).toLocaleString()} · ${(report.mode || 'unknown').toUpperCase()} MODE`),
        element('span', 'history-assessment', assessment)
      );
      const actions = element('div', 'history-actions');
      const compareLabel = element('label', 'history-compare-choice');
      const compareCheck = document.createElement('input');
      compareCheck.type = 'checkbox';
      compareCheck.checked = selectedHistoryIds.has(report.id);
      compareCheck.disabled = !compareCheck.checked && selectedHistoryIds.size >= 2;
      compareCheck.setAttribute('aria-label', `Select ${indicator.value || 'investigation'} for comparison`);
      compareCheck.addEventListener('change', () => {
        if (compareCheck.checked) selectedHistoryIds.add(report.id);
        else selectedHistoryIds.delete(report.id);
        renderHistory();
      });
      compareLabel.append(compareCheck, element('span', '', 'Compare'));
      const reopen = element('button', 'button button-secondary button-small', 'Open report');
      reopen.type = 'button';
      reopen.addEventListener('click', () => showReport(report, false));
      const remove = element('button', 'history-remove', 'Remove');
      remove.type = 'button';
      remove.setAttribute('aria-label', `Remove investigation ${indicator.value || index + 1} from history`);
      remove.addEventListener('click', () => {
        const updated = readHistory().filter(item => item.id !== report.id);
        localStorage.setItem(HISTORY_KEY, JSON.stringify(updated));
        selectedHistoryIds.delete(report.id);
        renderHistory();
        renderComparison();
      });
      actions.append(compareLabel, reopen, remove);
      row.append(details, actions);
      list.appendChild(row);
    });
  }

  function sourceLabel(source) {
    if (!source) return 'Not included';
    if (source.available && source.data) return 'Response received';
    return source.summary || source.status || 'Unavailable';
  }

  function comparisonMetric(report, label, value) {
    const cell = element('div', 'comparison-metric');
    cell.append(element('span', '', label), element('strong', '', value));
    return cell;
  }

  function renderComparison() {
    const panel = document.getElementById('history-comparison');
    if (!panel) return;
    const selected = readHistory().filter(report => selectedHistoryIds.has(report.id));
    if (selected.length !== 2) {
      panel.hidden = true;
      panel.replaceChildren();
      return;
    }
    panel.hidden = false;
    panel.replaceChildren();
    panel.append(element('p', 'eyebrow', 'SIDE-BY-SIDE REVIEW'), element('h3', 'comparison-title', 'Investigation comparison'));
    const grid = element('div', 'comparison-grid');
    selected.forEach(report => {
      const card = element('article', 'comparison-card');
      const indicator = report.indicator || {};
      const sources = report.sources || [];
      const responding = sources.filter(source => source.available && source.data).length;
      const assessment = report.unifiedAssessment?.level || 'Insufficient evidence';
      card.append(
        element('p', 'comparison-date', new Date(report.createdAt || Date.now()).toLocaleString()),
        element('h4', 'comparison-indicator', indicator.value || 'Unknown indicator'),
        element('span', 'comparison-assessment', assessment)
      );
      const metrics = element('div', 'comparison-metrics');
      metrics.append(
        comparisonMetric(report, 'Indicator type', String(indicator.type || 'Unknown').toUpperCase()),
        comparisonMetric(report, 'Mode', String(report.mode || 'Unknown').toUpperCase()),
        comparisonMetric(report, 'Sources responding', `${responding}/${sources.length || 0}`)
      );
      const providerList = element('div', 'comparison-providers');
      providerList.append(element('strong', '', 'Provider coverage'));
      ['VirusTotal', 'AbuseIPDB', 'URLhaus', 'AlienVault OTX', 'Shodan', 'ThreatFox', 'MalwareBazaar', 'RIPEstat'].forEach(name => {
        const source = sources.find(item => String(item.source || '').toLowerCase() === name.toLowerCase());
        const line = element('div', 'comparison-provider');
        line.append(element('span', '', name), element('span', '', sourceLabel(source)));
        providerList.append(line);
      });
      card.append(metrics, providerList);
      grid.append(card);
    });
    panel.append(grid);
    panel.append(element('p', 'comparison-footnote', 'Comparison uses the information saved in each browser history record. Older records may not contain full provider payloads. A change in assessment is not proof that an indicator changed behaviour.'));
    const close = element('button', 'button button-secondary button-small', 'Close comparison');
    close.type = 'button';
    close.addEventListener('click', () => { selectedHistoryIds.clear(); renderHistory(); });
    panel.append(close);
  }

  // Browser-local case workspace for the private single-user prototype.
  let CASES_KEY = 'avenor-cases-v1';
  let activeCaseId = null;
  const readCases = () => { try { const value = JSON.parse(localStorage.getItem(CASES_KEY) || '[]'); return Array.isArray(value) ? value : []; } catch (_) { return []; } };
  const writeCases = cases => { try { localStorage.setItem(CASES_KEY, JSON.stringify(cases)); scheduleWorkspaceSync(); return true; } catch (_) { return false; } };
  function renderCases() {
    const list = document.getElementById('case-list'), detail = document.getElementById('case-detail'); if (!list || !detail) return;
    const cases = readCases(), history = readHistory(); if (!cases.some(item => item.id === activeCaseId)) activeCaseId = cases[0]?.id || null;
    list.replaceChildren(); detail.replaceChildren();
    if (!cases.length) { list.appendChild(element('p','history-empty','No cases yet. Create a case to group investigations.')); detail.appendChild(element('p','history-empty','Select a case to attach investigations and review its evidence map.')); return; }
    cases.forEach(item => { const button=element('button',`case-select${item.id===activeCaseId?' active':''}`,''); button.type='button'; button.append(element('strong','',item.name),element('small','',`${(item.reportIds||[]).length} linked investigation(s)`)); button.addEventListener('click',()=>{activeCaseId=item.id;renderCases();}); list.appendChild(button); });
    const current=cases.find(item=>item.id===activeCaseId); if(!current)return;
    detail.append(element('h3','case-detail-title',current.name),element('p','case-detail-meta',`Created ${new Date(current.createdAt).toLocaleString()} · ${(current.reportIds||[]).length} linked investigation(s)`));
    const toolbar=element('div','case-toolbar'); const select=document.createElement('select'); select.className='intel-control'; select.setAttribute('aria-label','Choose saved investigation to add'); select.append(new Option('Choose an investigation…',''));
    history.filter(report=>!(current.reportIds||[]).includes(report.id)).forEach(report=>select.append(new Option(`${report.indicator?.value||'Unknown'} · ${report.unifiedAssessment?.level||'Unassessed'}`,report.id)));
    const attach=element('button','button button-secondary button-small','Add investigation'); attach.type='button'; attach.disabled=select.options.length<2; attach.addEventListener('click',()=>{if(!select.value)return;current.reportIds=[...(current.reportIds||[]),select.value];writeCases(cases);renderCases();});
    const exportButton=element('button','button button-secondary button-small','Export case'); exportButton.type='button'; exportButton.addEventListener('click',()=>{const reports=history.filter(report=>(current.reportIds||[]).includes(report.id));const blob=new Blob([JSON.stringify({product:'AVENOR',exportedAt:new Date().toISOString(),case:current,reports},null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=`avenor-case-${current.name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'export'}.json`;a.click();URL.revokeObjectURL(url);});
    const removeCase=element('button','button button-secondary button-small','Delete case');removeCase.type='button';removeCase.addEventListener('click',()=>{if(!confirm('Delete this case? Linked investigation history will remain.'))return;writeCases(cases.filter(item=>item.id!==current.id));activeCaseId=null;renderCases();});
    toolbar.append(select,attach,exportButton,removeCase);detail.appendChild(toolbar);
    const linked=history.filter(report=>(current.reportIds||[]).includes(report.id)); if(!linked.length){detail.appendChild(element('p','history-empty','No investigations linked yet. Use the selector above to add saved reports.'));return;}
    // Visualize only recorded case membership and provider provenance. These edges
    // are not claims that indicators share infrastructure or belong to one actor.
    const graphPanel=element('section','evidence-graph-panel');
    graphPanel.append(element('p','eyebrow','INVESTIGATION EVIDENCE GRAPH'),element('p','evidence-graph-note','Connections show case membership and which providers returned a response. AVENOR does not infer threat-actor or shared-infrastructure relationships here.'));
    const svgNS='http://www.w3.org/2000/svg'; const svg=document.createElementNS(svgNS,'svg');
    const graphHeight=Math.max(170,linked.length*104+30); svg.setAttribute('viewBox',`0 0 920 ${graphHeight}`); svg.setAttribute('role','img'); svg.setAttribute('aria-label',`Evidence graph for ${current.name}: case, saved indicators and provider responses`); svg.classList.add('evidence-graph');
    const addSvg=(tag,attrs,textValue)=>{const node=document.createElementNS(svgNS,tag);Object.entries(attrs||{}).forEach(([key,value])=>node.setAttribute(key,String(value)));if(textValue!==undefined)node.textContent=textValue;svg.appendChild(node);return node;};
    const caseY=graphHeight/2; addSvg('rect',{x:18,y:caseY-25,width:180,height:50,rx:8,class:'graph-case-node'}); addSvg('text',{x:108,y:caseY+4,'text-anchor':'middle',class:'graph-node-label'},current.name.length>22?`${current.name.slice(0,19)}…`:current.name);
    linked.forEach((report,index)=>{const y=55+index*104; addSvg('path',{d:`M 198 ${caseY} C 250 ${caseY}, 250 ${y}, 300 ${y}`,class:'graph-edge'}); addSvg('rect',{x:300,y:y-24,width:240,height:48,rx:7,class:'graph-indicator-node'}); const indicatorText=String(report.indicator?.value||'Unknown'); addSvg('text',{x:420,y:y-2,'text-anchor':'middle',class:'graph-node-label'},indicatorText.length>31?`${indicatorText.slice(0,28)}…`:indicatorText); addSvg('text',{x:420,y:y+13,'text-anchor':'middle',class:'graph-node-sub'},String(report.indicator?.type||'indicator').toUpperCase());
      const providers=(report.sources||[]).slice(0,6); if(!providers.length){addSvg('text',{x:650,y:y+4,class:'graph-node-sub'},'No provider results recorded');}
      providers.forEach((source,providerIndex)=>{const py=y-((providers.length-1)*15)/2+providerIndex*30; addSvg('path',{d:`M 540 ${y} C 590 ${y}, 590 ${py}, 650 ${py}`,class:'graph-edge'}); addSvg('rect',{x:650,y:py-12,width:245,height:24,rx:5,class:source.status==='success'?'graph-provider-node':'graph-provider-missing'}); const label=`${source.source}: ${source.status==='success'?'response':'unavailable'}`; addSvg('text',{x:662,y:py+4,class:'graph-provider-label'},label.length>34?`${label.slice(0,31)}…`:label);});
    });
    graphPanel.appendChild(svg); const graphLegend=element('div','evidence-graph-legend'); graphLegend.append(element('span','','Case'),element('span','','Saved indicator'),element('span','','Provider response')); graphPanel.appendChild(graphLegend); detail.appendChild(graphPanel);
    const map=element('div','evidence-map');map.appendChild(element('p','eyebrow','PROVIDER PROVENANCE DETAILS'));
    linked.forEach(report=>{const group=element('div','evidence-map-row');const indicator=element('div','evidence-map-indicator');indicator.append(element('strong','',report.indicator?.value||'Unknown'),element('small','',String(report.indicator?.type||'indicator').toUpperCase()));const providers=element('div','evidence-map-providers');(report.sources||[]).forEach(source=>providers.appendChild(element('span',`evidence-provider ${source.status==='success'?'received':'missing'}`,`${source.source}: ${source.status==='success'?'response':'unavailable'}`)));if(!(report.sources||[]).length)providers.appendChild(element('span','evidence-provider missing','No external provider results'));group.append(indicator,providers);map.appendChild(group);});detail.appendChild(map);
    const linkedList=element('div','case-linked-list');linked.forEach(report=>{const row=element('div','case-linked-row');row.append(element('span','',report.indicator?.value||'Unknown'),element('small','',report.unifiedAssessment?.level||'Unassessed'));const unlink=element('button','history-remove','Unlink');unlink.type='button';unlink.addEventListener('click',()=>{current.reportIds=(current.reportIds||[]).filter(id=>id!==report.id);writeCases(cases);renderCases();});row.appendChild(unlink);linkedList.appendChild(row);});detail.appendChild(linkedList);
  }
  document.getElementById('case-create-form')?.addEventListener('submit',event=>{event.preventDefault();const input=document.getElementById('case-name'),name=input.value.trim();if(!name)return;const cases=readCases(),item={id:`case-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,name,createdAt:new Date().toISOString(),reportIds:[]};cases.unshift(item);if(!writeCases(cases)){alert('Browser storage is full. Export or remove old local data before creating another case.');return;}activeCaseId=item.id;input.value='';renderCases();});
  renderCases();
  initializeWorkspaceStorage();

  document.getElementById('compare-history')?.addEventListener('click', renderComparison);

  document.getElementById('history-search')?.addEventListener('input', renderHistory);
  document.getElementById('history-filter')?.addEventListener('change', renderHistory);
  document.getElementById('export-history')?.addEventListener('click', () => {
    const history = readHistory();
    if (!history.length) return;
    const columns = ['indicator', 'type', 'assessment', 'mode', 'createdAt', 'sourcesResponding'];
    const rows = history.map(report => {
      const indicator = report.indicator || {};
      return [indicator.value || '', indicator.type || '', report.unifiedAssessment?.level || 'Insufficient evidence', report.mode || '', report.createdAt || '', (report.sources || []).filter(source => source.available && source.data).length];
    });
    const escapeCsv = value => `"${String(value ?? '').replace(/"/g, '""')}"`;
    const csv = [columns, ...rows].map(row => row.map(escapeCsv).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `avenor-investigation-history-${new Date().toISOString().slice(0,10)}.csv`;
    document.body.appendChild(link); link.click(); link.remove(); URL.revokeObjectURL(url);
  });

  document.getElementById('clear-history')?.addEventListener('click', () => {
    localStorage.removeItem(HISTORY_KEY);
    scheduleWorkspaceSync();
    selectedHistoryIds.clear();
    renderHistory();
    renderComparison();
  });
  renderHistory();

  form.addEventListener('submit', async event => {
    event.preventDefault();
    errorBox.hidden = true;
    const mode = selectedMode();
    const sources = [...form.querySelectorAll('input[name="sources"]:checked')].map(input => input.value);
    if ((mode === 'apis' || mode === 'combined') && sources.length === 0) {
      errorBox.textContent = 'Select at least one configured external source.'; errorBox.hidden = false; return;
    }
    const payload = {
      type: document.getElementById('indicator-type').value,
      indicator: document.getElementById('indicator-value').value.trim(),
      question: document.getElementById('investigation-question').value.trim(),
      mode,
      provider: document.getElementById('ai-provider').value,
      sources
    };
    submitButton.disabled = true;
    submitButton.textContent = 'Investigating…';
    try {
      const response = await fetch('/api/investigate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'The investigation could not be completed.');
      showReport(result);
    } catch (error) {
      errorBox.textContent = error.message.includes('Failed to fetch') ? 'Could not reach the AVENOR backend. Start the server with npm start.' : error.message;
      errorBox.hidden = false;
    } finally { submitButton.disabled = false; updateMode(); }
  });

  function escapeReportHtml(value) {
    return String(value ?? '').replace(/[&<>\"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', "'": '&#39;' })[char]);
  }

  function reportList(items, emptyText = 'No items recorded.') {
    return items?.length ? `<ul>${items.map(item => `<li>${escapeReportHtml(item)}</li>`).join('')}</ul>` : `<p class=\"muted\">${escapeReportHtml(emptyText)}</p>`;
  }

  function buildProfessionalReport(report) {
    const assessment = report.unifiedAssessment || {};
    const sources = report.sources || [];
    const successful = sources.filter(source => source.status === 'success');
    const unavailable = sources.filter(source => source.status !== 'success');
    const facts = (assessment.facts || []).map(([label, value]) => `<tr><th>${escapeReportHtml(label)}</th><td>${escapeReportHtml(value)}</td></tr>`).join('');
    const providerCards = sources.map(source => `<article class=\"provider\"><div class=\"provider-head\"><h3>${escapeReportHtml(source.source)}</h3><span class=\"status ${source.status === 'success' ? 'ok' : 'missing'}\">${escapeReportHtml(source.status === 'success' ? 'Response received' : 'Unavailable')}</span></div><p>${escapeReportHtml(source.summary || 'No provider summary was returned.')}</p><p class=\"muted\">Checked: ${escapeReportHtml(source.checkedAt ? new Date(source.checkedAt).toLocaleString() : 'Timestamp not supplied')} · Source: ${escapeReportHtml(source.source)}</p>${source.data ? `<details><summary>View returned provider data</summary><pre>${escapeReportHtml(JSON.stringify(source.data, null, 2))}</pre></details>` : ''}</article>`).join('');
    const aiSection = report.ai ? `<section><h2>AI-assisted analysis</h2><p class=\"muted\">${escapeReportHtml(report.ai.provider)} · ${escapeReportHtml(report.ai.model)}</p><div class=\"ai-text\">${escapeReportHtml(report.ai.text)}</div></section>` : '';
    const evidence = reportList(assessment.evidence || []);
    const notes = reportList(assessment.analystNotes || []);
    const limitations = reportList(assessment.limitations || [], 'No additional limitations were recorded.');
    const created = report.createdAt ? new Date(report.createdAt).toLocaleString() : 'Not supplied';
    const indicator = `${String(report.indicator?.type || 'indicator').toUpperCase()} · ${report.indicator?.value || 'Unknown'}`;
    return `<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>AVENOR Investigation Report — ${escapeReportHtml(report.indicator?.value || 'Indicator')}</title><style>
      :root{color-scheme:light;--ink:#142238;--muted:#5b6b80;--line:#dce4ee;--panel:#f4f7fb;--accent:#176ca5}*{box-sizing:border-box}body{margin:0;background:#eef2f7;color:var(--ink);font:15px/1.6 Inter,Arial,sans-serif}.sheet{max-width:1040px;margin:32px auto;background:#fff;padding:52px 58px;box-shadow:0 12px 40px #14223818}.top{display:flex;justify-content:space-between;gap:24px;border-bottom:2px solid var(--ink);padding-bottom:22px}.brand{font-size:22px;font-weight:800;letter-spacing:.16em}.eyebrow{color:var(--accent);font-size:11px;font-weight:800;letter-spacing:.16em;text-transform:uppercase}h1{font-size:30px;line-height:1.2;margin:12px 0}h2{font-size:19px;margin:34px 0 12px;border-bottom:1px solid var(--line);padding-bottom:8px}h3{font-size:15px;margin:0}.meta,.muted{color:var(--muted);font-size:12px}.summary{background:var(--panel);border-left:4px solid var(--accent);padding:20px;margin:24px 0}.level{font-weight:800;font-size:19px;margin:0 0 8px}.facts{width:100%;border-collapse:collapse;margin:14px 0}.facts th,.facts td{text-align:left;vertical-align:top;padding:9px 12px;border-bottom:1px solid var(--line)}.facts th{width:32%;color:var(--muted);font-weight:600}.provider{border:1px solid var(--line);border-radius:8px;padding:16px;margin:12px 0;break-inside:avoid}.provider-head{display:flex;justify-content:space-between;gap:12px;align-items:center}.status{font-size:11px;font-weight:700;padding:4px 8px;border-radius:20px}.status.ok{background:#e5f4ed;color:#17613e}.status.missing{background:#f2f3f5;color:#5e6875}.provider p{margin:8px 0}.ai-text{white-space:pre-wrap;background:var(--panel);padding:16px;border-radius:8px}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#f6f8fa;padding:12px;border-radius:6px;font-size:11px}details{margin-top:12px}summary{cursor:pointer;color:var(--accent);font-weight:700}li{margin:5px 0}.disclaimer{margin-top:32px;padding:16px;border:1px solid var(--line);font-size:12px;color:var(--muted)}.actions{max-width:1040px;margin:16px auto;display:flex;justify-content:flex-end;gap:10px}.actions button{border:0;border-radius:6px;padding:11px 16px;background:#17324e;color:white;font-weight:700;cursor:pointer}@media(max-width:700px){.sheet{margin:0;padding:26px 20px}.top{display:block}.actions{padding:12px}}@media print{body{background:white}.sheet{margin:0;max-width:none;padding:12mm 14mm;box-shadow:none}.actions{display:none}a{color:inherit;text-decoration:none}h2{break-after:avoid}.provider{break-inside:avoid}}
      </style></head><body><div class=\"actions\"><button id=\"print-report\" type=\"button\">Print / Save as PDF</button></div><main class=\"sheet\"><header class=\"top\"><div><div class=\"brand\">AVENOR</div><p class=\"eyebrow\">Defensive Cybersecurity Intelligence</p></div><div class=\"meta\">INVESTIGATION REPORT<br>Generated ${escapeReportHtml(new Date().toLocaleString())}</div></header><h1>Investigation Report</h1><p class=\"meta\">${escapeReportHtml(indicator)}<br>Investigation date: ${escapeReportHtml(created)} · Mode: ${escapeReportHtml(String(report.mode || 'unknown').toUpperCase())}</p><div class=\"summary\"><p class=\"eyebrow\">Executive assessment</p><p class=\"level\">${escapeReportHtml(assessment.level || 'Insufficient evidence')}</p><p>${escapeReportHtml(assessment.explanation || 'No unified assessment was recorded.')}</p><p><strong>Corroboration:</strong> ${escapeReportHtml(assessment.corroboration || 'Not assessed')}<br>${escapeReportHtml(assessment.corroborationNote || '')}</p><p class=\"muted\">${successful.length} provider response(s) received · ${unavailable.length} unavailable</p></div><section><h2>Assessment details</h2><table class=\"facts\"><tbody>${facts || '<tr><td>No assessment facts recorded.</td></tr>'}</tbody></table></section><section><h2>Evidence recorded</h2>${evidence}</section><section><h2>Analyst notes</h2>${notes}</section><section><h2>Recommended defensive actions</h2><p>${escapeReportHtml(assessment.recommendation || 'Review the returned evidence, validate it with independent sources and follow the established incident-response process.')}</p></section><section><h2>Provider results & provenance</h2>${providerCards || '<p class=\"muted\">No external provider results were recorded for this investigation.</p>'}</section>${aiSection}<section><h2>Limitations</h2>${limitations}<p>${escapeReportHtml(report.notice || 'A missing record does not prove an indicator is safe.')}</p></section><div class=\"disclaimer\"><strong>Important:</strong> This report reflects only the data recorded by AVENOR at the time of investigation. Provider coverage, data freshness and false positives may affect interpretation. This is an investigative aid, not a certification that an indicator is malicious or benign. Validate material findings before taking action.</div><p class=\"meta\">AVENOR · Explore. Understand. Build.</p></main><script>document.getElementById('print-report')?.addEventListener('click', () => window.print());</script></body></html>`;
  }

  downloadButton.addEventListener('click', () => {
    if (!latestReport) return;
    const html = buildProfessionalReport(latestReport);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a'); link.href = url; link.download = `avenor-investigation-report-${Date.now()}.html`; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  loadStatus();
})();
