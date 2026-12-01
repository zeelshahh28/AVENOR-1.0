(function () {
  const $ = (selector) => document.querySelector(selector);
  const escapeHTML = (value) => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const ipv4ToInt = (ip) => {
    const parts = ip.split('.');
    if (parts.length !== 4 || parts.some(part => !/^\d{1,3}$/.test(part) || Number(part) > 255)) return null;
    return parts.reduce((value, part) => ((value << 8) | Number(part)) >>> 0, 0);
  };
  const intToIPv4 = (value) => [24,16,8,0].map(shift => (value >>> shift) & 255).join('.');
  const maskFromPrefix = (prefix) => prefix === 0 ? 0 : (0xffffffff << (32-prefix)) >>> 0;

  function setupSubnet() {
    const form = $('#subnet-form'), input = $('#subnet-input'), results = $('#subnet-results'), error = $('#subnet-error');
    form.addEventListener('submit', event => {
      event.preventDefault(); error.hidden = true;
      const match = input.value.trim().match(/^([^/]+)(?:\/(\d{1,2}))?$/);
      const address = match && ipv4ToInt(match[1]);
      const prefix = match && match[2] !== undefined ? Number(match[2]) : 24;
      if (address === null || address === false || !match || prefix < 0 || prefix > 32) { error.textContent = 'Enter a valid IPv4 address and CIDR prefix, such as 192.168.1.10/24.'; error.hidden = false; return; }
      const mask = maskFromPrefix(prefix), network = (address & mask) >>> 0, broadcast = (network | (~mask >>> 0)) >>> 0;
      const total = Math.pow(2, 32-prefix), usable = prefix >= 31 ? (prefix === 31 ? 2 : 1) : Math.max(0, total-2);
      const first = prefix >= 31 ? network : network + 1, last = prefix >= 31 ? broadcast : broadcast - 1;
      const rows = [
        ['Network address', intToIPv4(network)], ['Broadcast address', intToIPv4(broadcast)], ['Subnet mask', intToIPv4(mask)],
        ['Wildcard mask', intToIPv4((~mask) >>> 0)], ['First usable address', prefix === 32 ? 'Not applicable (/32)' : intToIPv4(first)],
        ['Last usable address', prefix === 32 ? 'Not applicable (/32)' : intToIPv4(last)], ['Total addresses', total.toLocaleString()], ['Usable host addresses', usable.toLocaleString()]
      ];
      results.innerHTML = `<div class="subnet-result-grid">${rows.map(([label,value]) => `<div class="subnet-result-item"><span>${label}</span><strong>${escapeHTML(value)}</strong></div>`).join('')}</div><p class="lab-result-note">${prefix === 31 ? 'A /31 is commonly used for point-to-point links.' : prefix === 32 ? 'A /32 identifies a single host address.' : `The ${escapeHTML(match[1])}/${prefix} address belongs to the ${intToIPv4(network)}/${prefix} network.`}</p>`;
    });
    form.requestSubmit();
  }

  function setupDNS() {
    const form = $('#dns-form'), domainInput = $('#dns-domain'), typeInput = $('#dns-type'), button = $('#dns-submit'), results = $('#dns-results'), error = $('#dns-error');
    form.addEventListener('submit', async event => {
      event.preventDefault(); error.hidden = true;
      const domain = domainInput.value.trim().replace(/\.$/, '');
      if (!/^(?=.{1,253}$)([a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$/.test(domain)) {
        error.textContent = 'Enter a valid public domain name, such as example.com.'; error.hidden = false; return;
      }
      button.disabled = true; button.textContent = 'Looking up…';
      results.innerHTML = '<div class="subnet-placeholder">Contacting AVENOR DNS service…</div>';
      try {
        const params = new URLSearchParams({ domain, type: typeInput.value });
        const response = await fetch(`/api/dns?${params.toString()}`, { headers: { accept: 'application/json' } });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.ok) throw new Error(data.error || `DNS service returned HTTP ${response.status}.`);
        const answers = Array.isArray(data.answers) ? data.answers : [];
        results.innerHTML = `<div class="dns-summary"><span class="category-tag">${escapeHTML(data.type)} RECORDS</span><strong>${escapeHTML(data.statusText)}</strong><small>${answers.length} answer${answers.length === 1 ? '' : 's'} · ${escapeHTML(data.domain)}</small></div>${answers.length ? `<div class="dns-answer-list">${answers.map(record => `<div class="dns-answer"><code>${escapeHTML(record.value)}</code><span>TTL ${Number(record.ttl).toLocaleString()}s</span></div>`).join('')}</div>` : `<p class="lab-result-note">No ${escapeHTML(data.type)} records were returned. DNS status: ${escapeHTML(data.statusText)}.</p>`}<p class="lab-result-note">Resolver: ${escapeHTML(data.resolver)}. Checked ${escapeHTML(new Date(data.checkedAt).toLocaleString())}. This is a DNS response, not a security or reputation assessment.</p>`;
      } catch (err) {
        results.innerHTML = '<div class="subnet-placeholder">DNS lookup could not be completed.</div>';
        error.textContent = `Lookup failed: ${err.message}`; error.hidden = false;
      } finally { button.disabled = false; button.textContent = 'Look up'; }
    });
    async function quickTxtLookup(name, label) {
      error.hidden=true;results.innerHTML=`<div class="subnet-placeholder">Checking ${label} TXT record for ${escapeHTML(name)}…</div>`;
      try { const response=await fetch(`/api/dns?${new URLSearchParams({domain:name,type:'TXT'})}`,{headers:{accept:'application/json'}});const data=await response.json().catch(()=>({}));if(!response.ok||!data.ok)throw new Error(data.error||`DNS returned HTTP ${response.status}.`);const records=(data.answers||[]).map(item=>item.value);const matching=label==='SPF'?records.filter(value=>/^\s*"?v=spf1\b/i.test(value)):records.filter(value=>/^\s*"?v=DMARC1\b/i.test(value));results.innerHTML=`<div class="dns-summary"><span class="category-tag">${label} CHECK</span><strong>${matching.length?'TXT record found':'No matching TXT record found'}</strong><small>${escapeHTML(name)}</small></div>${matching.length?`<div class="dns-answer-list">${matching.map(value=>`<div class="dns-answer"><code>${escapeHTML(value)}</code></div>`).join('')}</div>`:'<p class="lab-result-note">No matching record was returned. This lookup alone does not establish the domain’s overall email security posture.</p>'}<p class="lab-result-note">Cloudflare DNS-over-HTTPS · Checked ${escapeHTML(new Date(data.checkedAt).toLocaleString())}. Review the record syntax and policy separately.</p>`; }
      catch(err){error.textContent=`${label} lookup failed: ${err.message}`;error.hidden=false;}
    }
    $('#check-spf')?.addEventListener('click',()=>{const domain=domainInput.value.trim().replace(/\.$/,'');quickTxtLookup(domain,'SPF');});
    $('#check-dmarc')?.addEventListener('click',()=>{const domain=domainInput.value.trim().replace(/\.$/,'');if(!domain){error.textContent='Enter a domain first.';error.hidden=false;return;}quickTxtLookup(`_dmarc.${domain}`,'DMARC');});
  }

  function setupDiagnostics() {
    const form = $('#diagnostics-form'), host = $('#diagnostics-host'), port = $('#diagnostics-port');
    const button = $('#diagnostics-submit'), error = $('#diagnostics-error'), results = $('#diagnostics-results');
    form.addEventListener('submit', async event => {
      event.preventDefault(); error.hidden = true; button.disabled = true; button.textContent = 'Testing…';
      results.innerHTML = '<div class="subnet-placeholder">Resolving hostname and testing TCP connectivity…</div>';
      try {
        const response = await fetch('/api/network/diagnostics', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ host: host.value.trim(), port: Number(port.value) }) });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.ok) throw new Error(data.error || `Diagnostics returned HTTP ${response.status}.`);
        results.innerHTML = `<div class="subnet-result-grid"><div class="subnet-result-item"><span>DNS resolution</span><strong>${Number(data.dnsMs)} ms</strong></div><div class="subnet-result-item"><span>Resolved addresses</span><strong>${data.addresses.length}</strong></div><div class="subnet-result-item"><span>TCP port ${Number(data.port)}</span><strong>${data.tcp.reachable ? 'Reachable' : 'Not reachable'}</strong></div><div class="subnet-result-item"><span>TCP connection time</span><strong>${data.tcp.reachable ? `${Number(data.tcp.durationMs)} ms` : '—'}</strong></div></div><div class="diagnostics-detail"><h3>Resolved addresses</h3>${data.addresses.map(item => `<div class="dns-answer"><code>${escapeHTML(item.address)}</code><span>IPv${Number(item.family)}</span></div>`).join('')}<p class="lab-result-note">${data.tcp.reachable ? 'The selected TCP port accepted a connection from the AVENOR server.' : `TCP connection was not established: ${escapeHTML(data.tcp.reason || 'No response')}`}</p><p class="lab-result-note">${escapeHTML(data.note)} Checked ${escapeHTML(new Date(data.checkedAt).toLocaleString())}.</p></div>`;
      } catch (err) { results.innerHTML = '<div class="subnet-placeholder">Diagnostics could not be completed.</div>'; error.textContent = err.message; error.hidden = false; }
      finally { button.disabled = false; button.textContent = 'Run tests'; }
    });
  }

  function setupPcap() {
    const fileInput = $('#pcap-file'), button = $('#pcap-analyze'), error = $('#pcap-error'), results = $('#pcap-results');
    const ipText = bytes => Array.from(bytes).join('.');
    button.addEventListener('click', async () => {
      error.hidden = true;
      const file = fileInput.files && fileInput.files[0];
      if (!file) { error.textContent = 'Choose a .pcap file first.'; error.hidden = false; return; }
      if (file.size > 25 * 1024 * 1024) { error.textContent = 'For this browser-based preview, choose a capture smaller than 25 MB.'; error.hidden = false; return; }
      button.disabled = true; button.textContent = 'Analyzing…'; results.innerHTML = '<div class="subnet-placeholder">Reading packets locally…</div>';
      try {
        const buffer = await file.arrayBuffer();
        if (buffer.byteLength < 24) throw new Error('The file is too small to be a valid PCAP capture.');
        const view = new DataView(buffer); const magic = view.getUint32(0, false);
        let little, nano = false;
        if (magic === 0xa1b2c3d4) little = false;
        else if (magic === 0xd4c3b2a1) little = true;
        else if (magic === 0xa1b23c4d) { little = false; nano = true; }
        else if (magic === 0x4d3cb2a1) { little = true; nano = true; }
        else throw new Error('This is not a supported classic PCAP file. PCAPNG is not supported yet.');
        const linkType = view.getUint32(20, little);
        if (![1, 101, 228].includes(linkType)) throw new Error(`Unsupported link type ${linkType}. Use Ethernet or raw IPv4 captures.`);
        let offset = 24, packetCount = 0, ipv4Count = 0, tcpCount = 0, udpCount = 0, icmpCount = 0, dnsCount = 0, truncated = 0;
        const endpoints = new Map(), conversations = new Map(), protocols = new Map();
        while (offset + 16 <= buffer.byteLength) {
          const included = view.getUint32(offset + 8, little); offset += 16;
          if (included > buffer.byteLength - offset) { truncated++; break; }
          const end = offset + included; packetCount++;
          let pos = offset, etherType = 0x0800;
          if (linkType === 1) { if (included < 14) { offset = end; continue; } etherType = view.getUint16(pos + 12, false); pos += 14; while (etherType === 0x8100 || etherType === 0x88a8) { if (pos + 4 > end) break; etherType = view.getUint16(pos + 2, false); pos += 4; } }
          if (etherType !== 0x0800 || pos + 20 > end) { offset = end; continue; }
          const versionIhl = view.getUint8(pos), ihl = (versionIhl & 15) * 4; if ((versionIhl >> 4) !== 4 || ihl < 20 || pos + ihl > end) { offset = end; continue; }
          ipv4Count++; const src = ipText(new Uint8Array(buffer, pos + 12, 4)), dst = ipText(new Uint8Array(buffer, pos + 16, 4));
          const protocol = view.getUint8(pos + 9), names = { 1: 'ICMP', 6: 'TCP', 17: 'UDP' }, name = names[protocol] || `IP protocol ${protocol}`;
          protocols.set(name, (protocols.get(name) || 0) + 1); endpoints.set(src, (endpoints.get(src) || 0) + 1); endpoints.set(dst, (endpoints.get(dst) || 0) + 1);
          let detail = name;
          if ((protocol === 6 || protocol === 17) && pos + ihl + 4 <= end) {
            const sport = view.getUint16(pos + ihl, false), dport = view.getUint16(pos + ihl + 2, false); detail = `${name} ${sport} → ${dport}`;
            if (protocol === 6) tcpCount++; else { udpCount++; if (sport === 53 || dport === 53) dnsCount++; }
            const pair = [src, sport, dst, dport].join(':'); const reverse = [dst, dport, src, sport].join(':'); const key = pair < reverse ? pair : reverse;
            const item = conversations.get(key) || { source: src, sourcePort: sport, destination: dst, destinationPort: dport, protocol: name, packets: 0 };
            item.packets++; conversations.set(key, item);
          } else if (protocol === 1) icmpCount++;
          offset = end;
        }
        const topEndpoints = [...endpoints.entries()].sort((a,b) => b[1]-a[1]).slice(0,10);
        const topConversations = [...conversations.values()].sort((a,b) => b.packets-a.packets).slice(0,12);
        const protocolRows = [...protocols.entries()].sort((a,b) => b[1]-a[1]);
        results.innerHTML = `<div class="subnet-result-grid"><div class="subnet-result-item"><span>Packets in file</span><strong>${packetCount.toLocaleString()}</strong></div><div class="subnet-result-item"><span>IPv4 packets</span><strong>${ipv4Count.toLocaleString()}</strong></div><div class="subnet-result-item"><span>TCP packets</span><strong>${tcpCount.toLocaleString()}</strong></div><div class="subnet-result-item"><span>UDP packets</span><strong>${udpCount.toLocaleString()}</strong></div><div class="subnet-result-item"><span>ICMP packets</span><strong>${icmpCount.toLocaleString()}</strong></div><div class="subnet-result-item"><span>DNS packets</span><strong>${dnsCount.toLocaleString()}</strong></div><div class="subnet-result-item"><span>Unique IPv4 endpoints</span><strong>${endpoints.size.toLocaleString()}</strong></div><div class="subnet-result-item"><span>Conversations</span><strong>${conversations.size.toLocaleString()}</strong></div></div><div class="pcap-tables"><div><h3>Protocol distribution</h3>${protocolRows.length ? protocolRows.map(([n,c]) => `<div class="dns-answer"><code>${escapeHTML(n)}</code><span>${c.toLocaleString()} packets</span></div>`).join('') : '<p class="lab-result-note">No IPv4 protocol packets found.</p>'}</div><div><h3>Top endpoints</h3>${topEndpoints.length ? topEndpoints.map(([ip,c]) => `<div class="dns-answer"><code>${escapeHTML(ip)}</code><span>${c.toLocaleString()} appearances</span></div>`).join('') : '<p class="lab-result-note">No IPv4 endpoints found.</p>'}</div></div><div class="pcap-conversations"><h3>Top conversations</h3>${topConversations.length ? `<div class="table-scroll"><table class="pcap-table"><thead><tr><th>Protocol</th><th>Source</th><th>Destination</th><th>Packets</th></tr></thead><tbody>${topConversations.map(c => `<tr><td>${c.protocol}</td><td>${escapeHTML(c.source)}:${c.sourcePort}</td><td>${escapeHTML(c.destination)}:${c.destinationPort}</td><td>${c.packets}</td></tr>`).join('')}</tbody></table></div>` : '<p class="lab-result-note">No TCP or UDP conversations found.</p>'}</div><p class="lab-result-note">Analyzed ${escapeHTML(file.name)} locally · ${nano ? 'Nanosecond' : 'Microsecond'} timestamps · ${truncated ? 'Capture ended with a truncated packet record.' : 'Capture parsed to end.'} Packet payloads are not uploaded or stored.</p>`;
      } catch (err) { results.innerHTML = '<div class="subnet-placeholder">Capture analysis could not be completed.</div>'; error.textContent = err.message; error.hidden = false; }
      finally { button.disabled = false; button.textContent = 'Analyze capture'; }
    });
  }

  document.addEventListener('DOMContentLoaded', () => { setupSubnet(); setupDNS(); setupDiagnostics(); setupPcap(); });
})();
