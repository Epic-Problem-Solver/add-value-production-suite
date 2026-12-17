(() => {
  'use strict';

  const REPO = 'Epic-Problem-Solver/add-value-production-suite';
  const FALLBACK_TAG = 'v0.1.0';
  const FALLBACK_RELEASE_BASE = `https://github.com/${REPO}/releases/download/${FALLBACK_TAG}`;

  const state = {
    tag: FALLBACK_TAG,
    assets: {
      'windows-x64': {
        url: `${FALLBACK_RELEASE_BASE}/production-suite-${FALLBACK_TAG}-windows-x64.zip`,
        size: '6.2 MB',
        name: `production-suite-${FALLBACK_TAG}-windows-x64.zip`,
      },
      'linux-x64': {
        url: `${FALLBACK_RELEASE_BASE}/production-suite-${FALLBACK_TAG}-linux-x64.zip`,
        size: '6.1 MB',
        name: `production-suite-${FALLBACK_TAG}-linux-x64.zip`,
      },
      'linux-arm64': {
        url: `${FALLBACK_RELEASE_BASE}/production-suite-${FALLBACK_TAG}-linux-arm64.zip`,
        size: '5.9 MB',
        name: `production-suite-${FALLBACK_TAG}-linux-arm64.zip`,
      },
      'macos-arm64': {
        url: `${FALLBACK_RELEASE_BASE}/production-suite-${FALLBACK_TAG}-macos-arm64.zip`,
        size: '6.0 MB',
        name: `production-suite-${FALLBACK_TAG}-macos-arm64.zip`,
      },
      'macos-amd64': {
        url: `${FALLBACK_RELEASE_BASE}/production-suite-${FALLBACK_TAG}-macos-amd64.zip`,
        size: '6.1 MB',
        name: `production-suite-${FALLBACK_TAG}-macos-amd64.zip`,
      },
      source: {
        url: `${FALLBACK_RELEASE_BASE}/source-${FALLBACK_TAG}.zip`,
        size: '2.3 MB',
        name: `source-${FALLBACK_TAG}.zip`,
      },
      sha256: {
        url: `${FALLBACK_RELEASE_BASE}/SHA256SUMS.txt`,
      },
    },
    os: 'windows-x64',
  };

  /* ------------------------------------------------------------------------
     1. Theme Polarity Toggle (Dark default <-> High-Contrast Swiss Light)
     ------------------------------------------------------------------------ */
  const root = document.documentElement;
  const themeToggle = document.getElementById('theme-toggle');
  const themeToggleLabel = document.getElementById('theme-toggle-label');
  const themeMeta = document.querySelector('meta[name="theme-color"]');

  function applyTheme(theme) {
    root.setAttribute('data-theme', theme);
    if (themeToggleLabel) {
      themeToggleLabel.textContent = theme === 'dark' ? 'LIGHT' : 'DARK';
    }
    if (themeMeta) {
      themeMeta.setAttribute('content', theme === 'dark' ? '#0f0d0b' : '#faf6ee');
    }
  }

  try {
    const saved = window.localStorage.getItem('avps-site-theme');
    if (saved === 'light' || saved === 'dark') {
      applyTheme(saved);
    }
  } catch {
    // Ignore storage errors in restricted environments
  }

  if (themeToggle) {
    themeToggle.addEventListener('click', () => {
      const next = root.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
      applyTheme(next);
      try {
        window.localStorage.setItem('avps-site-theme', next);
      } catch {
        // Ignore storage errors
      }
    });
  }

  /* ------------------------------------------------------------------------
     2. Interactive 5-Phase Workflow Console
     ------------------------------------------------------------------------ */
  const PHASE_SIDEBAR = {
    write: {
      title: 'WRITE',
      modules: ['Ideas', 'Script'],
      active: 'Script',
      note: 'Imports .fountain, Final Draft (.fdx), text-layer PDF, and plain text.',
    },
    visualize: {
      title: 'VISUALIZE',
      modules: ['Mood boards', 'Storyboards', 'Shot lists', 'Floor plans', 'Location scout', 'Pre-vis'],
      active: 'Storyboards',
      note: 'Sketch frames, build shot lists, lay out 2D floor plans, and export NLE timelines.',
    },
    breakdown: {
      title: 'BREAKDOWN',
      modules: ['Breakdown', 'Elements'],
      active: 'Breakdown',
      note: 'Tag text with keys 1–9, auto-number cast, and estimate shoot days by pace.',
    },
    plan: {
      title: 'PLAN',
      modules: ['Casting', 'Stripboard', 'Day Out of Days', 'Calendar', 'Budget', 'Contacts', 'Locations'],
      active: 'Stripboard',
      note: 'Drag or keyboard-sort strips, duplicate schedule versions, and export .ics or DOOD.',
    },
    shoot: {
      title: 'SHOOT',
      modules: ['Call sheets', 'Set log & DPR', 'Sides', 'Reports'],
      active: 'Call sheets',
      note: 'Export per-person PDFs, offline phone call sheets (<300 KB), and struck-through sides.',
    },
  };

  const phaseTabs = Array.from(document.querySelectorAll('[data-phase]'));
  const railButtons = Array.from(document.querySelectorAll('[data-rail-phase]'));
  const appWindow = document.getElementById('app-window');
  const phasePanels = Array.from(document.querySelectorAll('.phase-panel'));
  const sidebarTitle = document.getElementById('sidebar-phase-title');
  const sidebarModules = document.getElementById('sidebar-modules');
  const sidebarNote = document.getElementById('sidebar-note');

  function activatePhase(phaseKey) {
    if (!PHASE_SIDEBAR[phaseKey]) return;

    if (appWindow) {
      appWindow.setAttribute('data-active-phase', phaseKey);
    }

    phaseTabs.forEach((tab) => {
      const isSelected = tab.getAttribute('data-phase') === phaseKey;
      tab.setAttribute('aria-selected', String(isSelected));
    });

    railButtons.forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-rail-phase') === phaseKey);
    });

    phasePanels.forEach((panel) => {
      panel.hidden = panel.id !== `panel-${phaseKey}`;
    });

    const meta = PHASE_SIDEBAR[phaseKey];
    if (sidebarTitle) sidebarTitle.textContent = meta.title;
    if (sidebarNote) sidebarNote.textContent = meta.note;
    if (sidebarModules) {
      sidebarModules.innerHTML = '';
      meta.modules.forEach((name) => {
        const li = document.createElement('li');
        li.textContent = name;
        if (name === meta.active) li.className = 'current';
        sidebarModules.appendChild(li);
      });
    }
  }

  phaseTabs.forEach((tab, idx) => {
    tab.addEventListener('click', () => {
      activatePhase(tab.getAttribute('data-phase'));
    });

    tab.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
      event.preventDefault();
      const delta = event.key === 'ArrowRight' ? 1 : -1;
      const nextTab = phaseTabs[(idx + delta + phaseTabs.length) % phaseTabs.length];
      nextTab.focus();
      activatePhase(nextTab.getAttribute('data-phase'));
    });
  });

  railButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      activatePhase(btn.getAttribute('data-rail-phase'));
    });
  });

  /* ------------------------------------------------------------------------
     3. Interactive Breakdown Suggestion Demo (Phase 03)
     ------------------------------------------------------------------------ */
  const acceptBtn = document.getElementById('accept-suggestion-btn');
  const demoElementList = document.getElementById('demo-element-list');
  const demoDuffleTag = document.getElementById('demo-duffle-tag');
  let duffleAccepted = false;

  if (acceptBtn && demoElementList && demoDuffleTag) {
    acceptBtn.addEventListener('click', () => {
      duffleAccepted = !duffleAccepted;
      if (duffleAccepted) {
        const row = document.createElement('div');
        row.className = 'element-row';
        row.id = 'demo-added-duffle';
        row.innerHTML = '<span>SOAKED CANVAS DUFFLE</span><span class="element-cat">PROPS</span>';
        demoElementList.appendChild(row);
        demoDuffleTag.textContent = 'PROP: SOAKED CANVAS DUFFLE';
        demoDuffleTag.classList.add('script-tag-inv');
        acceptBtn.textContent = '✓ Accepted (Undo)';
      } else {
        const added = document.getElementById('demo-added-duffle');
        if (added) added.remove();
        demoDuffleTag.textContent = 'soaked canvas duffle';
        demoDuffleTag.classList.remove('script-tag-inv');
        acceptBtn.textContent = '+ Accept';
      }
    });
  }

  /* ------------------------------------------------------------------------
     4. Local MCP Code Snippets + Clipboard Copy
     ------------------------------------------------------------------------ */
  const MCP_SNIPPETS = {
    claude: `{
  "mcpServers": {
    "avps": {
      "command": "node",
      "args": [
        "/ABSOLUTE/PATH/TO/add-value-production-suite/dist-mcp/avps-mcp.mjs",
        "--dir",
        "/ABSOLUTE/PATH/TO/YOUR/AVPS/PROJECTS"
      ]
    }
  }
}`,
    cursor: `{
  "mcpServers": {
    "avps": {
      "command": "node",
      "args": [
        "/ABSOLUTE/PATH/TO/add-value-production-suite/dist-mcp/avps-mcp.mjs",
        "--file",
        "/ABSOLUTE/PATH/TO/MyFilm.avps"
      ]
    }
  }
}`,
    t3: `{
  "name": "avps",
  "transport": "stdio",
  "command": "node",
  "args": [
    "/ABSOLUTE/PATH/TO/add-value-production-suite/dist-mcp/avps-mcp.mjs",
    "--dir",
    "/ABSOLUTE/PATH/TO/YOUR/AVPS/PROJECTS"
  ]
}`,
    cli: `# Build the standalone offline MCP server (requires Node.js 22.13+)
npm run build:mcp

# Serve a folder of .avps projects in read-only mode
node dist-mcp/avps-mcp.mjs --dir /path/to/Projects --read-only`,
  };

  const mcpTabs = Array.from(document.querySelectorAll('[data-mcp-tab]'));
  const mcpCodeEl = document.getElementById('mcp-code-content');
  const copyMcpBtn = document.getElementById('copy-mcp-btn');

  mcpTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const key = tab.getAttribute('data-mcp-tab');
      if (!MCP_SNIPPETS[key]) return;
      mcpTabs.forEach((t) => t.setAttribute('aria-selected', String(t === tab)));
      if (mcpCodeEl) mcpCodeEl.textContent = MCP_SNIPPETS[key];
    });
  });

  async function copyText(text, btn) {
    const original = btn.textContent;
    try {
      await navigator.clipboard.writeText(text);
      btn.textContent = 'Copied';
    } catch {
      btn.textContent = 'Select';
    }
    window.setTimeout(() => {
      btn.textContent = original;
    }, 1600);
  }

  if (copyMcpBtn && mcpCodeEl) {
    copyMcpBtn.addEventListener('click', () => {
      copyText(mcpCodeEl.textContent || '', copyMcpBtn);
    });
  }

  document.querySelectorAll('[data-copy-target]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-copy-target');
      const target = targetId ? document.getElementById(targetId) : null;
      if (target) copyText(target.textContent || '', btn);
    });
  });

  /* ------------------------------------------------------------------------
     4b. Public Roadmap Status Filter
     ------------------------------------------------------------------------ */
  const roadmapFilterBtns = Array.from(document.querySelectorAll('[data-roadmap-filter]'));
  const roadmapItems = Array.from(document.querySelectorAll('[data-roadmap-status]'));

  function applyRoadmapFilter(filterKey) {
    roadmapFilterBtns.forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.getAttribute('data-roadmap-filter') === filterKey));
    });

    const visibleItems = [];
    roadmapItems.forEach((item) => {
      const status = item.getAttribute('data-roadmap-status');
      const show = filterKey === 'all' || status === filterKey;
      item.hidden = !show;
      item.classList.remove('is-first-visible', 'is-last-visible');
      if (show) visibleItems.push(item);
    });

    if (visibleItems.length > 0) {
      visibleItems[0].classList.add('is-first-visible');
      visibleItems[visibleItems.length - 1].classList.add('is-last-visible');
    }
  }

  if (roadmapFilterBtns.length > 0 && roadmapItems.length > 0) {
    roadmapFilterBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const filterKey = btn.getAttribute('data-roadmap-filter') || 'all';
        applyRoadmapFilter(filterKey);
      });
    });
    applyRoadmapFilter('all');
  }

  /* ------------------------------------------------------------------------
     5. OS Detection + Hero CTA & Checksum Command Sync
     ------------------------------------------------------------------------ */
  function detectPlatform() {
    const ua = navigator.userAgent || '';
    const platform = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '';
    const combined = `${platform} ${ua}`.toLowerCase();

    if (combined.includes('win')) return 'windows-x64';
    if (combined.includes('mac')) {
      return 'macos-arm64';
    }
    if (combined.includes('linux')) {
      if (combined.includes('aarch64') || combined.includes('arm64')) {
        return 'linux-arm64';
      }
      return 'linux-x64';
    }
    return 'windows-x64';
  }

  const OS_META = {
    'windows-x64': {
      label: 'Download Windows (x64)',
      cardId: 'card-windows',
      badgeId: 'badge-windows',
      badgeText: 'DETECTED · OFFICIAL',
      verifyCmd: (name) => `Get-FileHash -Algorithm SHA256 .\\${name}`,
    },
    'linux-x64': {
      label: 'Download Linux (x64)',
      cardId: 'card-linux',
      badgeId: 'badge-linux',
      badgeText: 'DETECTED · OFFICIAL',
      verifyCmd: () => 'sha256sum -c SHA256SUMS.txt --ignore-missing',
    },
    'linux-arm64': {
      label: 'Download Linux (arm64)',
      cardId: 'card-linux',
      badgeId: 'badge-linux',
      badgeText: 'DETECTED · OFFICIAL',
      verifyCmd: () => 'sha256sum -c SHA256SUMS.txt --ignore-missing',
    },
    'macos-arm64': {
      label: 'Install on Mac (PWA Guide)',
      heroHref: '#card-macos',
      heroMeta: 'SAFARI · CHROME · EDGE',
      cardId: 'card-macos',
      badgeId: 'badge-macos',
      badgeText: 'DETECTED · USE WEB APP',
      verifyCmd: (name) => `shasum -a 256 ${name}`,
    },
  };

  function renderDownloads() {
    const osKey = state.os;
    const osInfo = OS_META[osKey] || OS_META['windows-x64'];
    const asset = state.assets[osKey] || state.assets['windows-x64'];

    document.querySelectorAll('[data-release-tag]').forEach((el) => {
      el.textContent = state.tag;
    });

    const heroBtn = document.getElementById('hero-download-btn');
    const heroLabel = document.getElementById('hero-download-label');
    const heroMeta = document.getElementById('hero-download-meta');
    const closingBtn = document.getElementById('closing-download-btn');
    const verifyCmdEl = document.getElementById('verify-cmd');
    const shaLink = document.getElementById('sha256-link');

    if (heroBtn) heroBtn.setAttribute('href', osInfo.heroHref || asset.url);
    if (heroLabel) heroLabel.textContent = osInfo.label;
    if (heroMeta) heroMeta.textContent = osInfo.heroMeta || `${state.tag} · ${asset.size}`;
    if (closingBtn) closingBtn.setAttribute('href', osInfo.heroHref ? '#download' : asset.url);
    if (verifyCmdEl) verifyCmdEl.textContent = osInfo.verifyCmd(asset.name);
    if (shaLink && state.assets.sha256) shaLink.setAttribute('href', state.assets.sha256.url);

    // Update all platform download buttons & sizes
    Object.keys(state.assets).forEach((key) => {
      const a = state.assets[key];
      document.querySelectorAll(`[data-asset="${key}"]`).forEach((el) => {
        el.setAttribute('href', a.url);
      });
      if (a.size) {
        document.querySelectorAll(`[data-size="${key}"]`).forEach((el) => {
          el.textContent = a.size;
        });
      }
    });

    // Highlight detected OS card
    ['card-windows', 'card-linux', 'card-macos'].forEach((id) => {
      const card = document.getElementById(id);
      if (card) card.classList.toggle('detected', id === osInfo.cardId);
    });

    const badgeEl = document.getElementById(osInfo.badgeId);
    if (badgeEl) {
      badgeEl.textContent = osInfo.badgeText;
      badgeEl.classList.add('badge-solid');
    }
  }

  state.os = detectPlatform();
  renderDownloads();

  /* ------------------------------------------------------------------------
     6. Live GitHub Releases Hydration (Non-blocking, graceful fallback)
     ------------------------------------------------------------------------ */
  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return '';
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  async function hydrateLatestRelease() {
    try {
      const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
        headers: { Accept: 'application/vnd.github+json' },
      });
      if (!res.ok) return;
      const data = await res.json();
      if (!data || !data.tag_name || !Array.isArray(data.assets)) return;

      state.tag = data.tag_name;

      if (data.published_at) {
        const d = new Date(data.published_at);
        const dateEl = document.getElementById('release-date');
        if (dateEl && !Number.isNaN(d.getTime())) {
          dateEl.textContent = `Published ${d.toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          })}`;
        }
      }

      const matchers = [
        ['windows-x64', /windows-x64\.zip$/i],
        ['linux-x64', /linux-x64\.zip$/i],
        ['linux-arm64', /linux-arm64\.zip$/i],
        ['macos-arm64', /macos-arm64\.zip$/i],
        ['macos-amd64', /macos-amd64\.zip$/i],
        ['source', /^source-.*\.zip$/i],
        ['sha256', /^SHA256SUMS\.txt$/i],
      ];

      data.assets.forEach((asset) => {
        for (const [key, pattern] of matchers) {
          if (pattern.test(asset.name)) {
            state.assets[key] = {
              url: asset.browser_download_url,
              size: formatBytes(asset.size) || state.assets[key].size,
              name: asset.name,
            };
          }
        }
      });

      renderDownloads();
    } catch {
      // Offline or GitHub API rate-limited — fallback v0.1.0 remains active
    }
  }

  hydrateLatestRelease();
})();
