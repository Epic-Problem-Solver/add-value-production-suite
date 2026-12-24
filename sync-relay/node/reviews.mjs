import { randomBytes } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

function randomToken(bytes = 16) {
  return randomBytes(bytes).toString('base64url')
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function safeImageDataUrl(value) {
  if (typeof value !== 'string') return ''
  return /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(value) ? value : ''
}

function safeHex(value) {
  if (typeof value !== 'string') return ''
  return /^#[0-9a-fA-F]{3,8}$/.test(value.trim()) ? value.trim() : ''
}

export function renderClientReviewPage(review, baseOrigin) {
  const commentUrl = `${baseOrigin}/reviews/${encodeURIComponent(review.reviewId)}/v/${encodeURIComponent(review.token)}/comment`
  const decisionUrl = `${baseOrigin}/reviews/${encodeURIComponent(review.reviewId)}/v/${encodeURIComponent(review.token)}/decision`
  const itemTitles = new Map(review.items.map((item) => [item.id, item.title]))

  const statusText =
    review.approval.status === 'approved'
      ? `✓ Approved${review.approval.by ? ` by ${review.approval.by}` : ''}`
      : review.approval.status === 'changes-requested'
        ? `Changes requested${review.approval.by ? ` by ${review.approval.by}` : ''}`
        : 'Awaiting client review'

  const statusColor =
    review.approval.status === 'approved'
      ? '#135c36'
      : review.approval.status === 'changes-requested'
        ? '#963e12'
        : '#3c342c'

  const cardsHtml = review.items
    .map((item) => {
      const imgSrc = safeImageDataUrl(item.imageDataUrl)
      const paletteHtml = Array.isArray(item.palette) && item.palette.length > 0
        ? `<div class="swatches">${item.palette
            .map((hex) => safeHex(hex))
            .filter(Boolean)
            .map((hex) => `<span class="swatch" style="background:${hex}" title="${hex}"></span>`)
            .join('')}</div>`
        : ''
      return [
        `<article class="card" data-item-id="${escapeHtml(item.id)}">`,
        imgSrc ? `<img class="card-img" src="${imgSrc}" alt="${escapeHtml(item.title)}">` : '',
        '<div class="card-body">',
        item.subtitle ? `<div class="card-sub">${escapeHtml(item.subtitle)}</div>` : '',
        `<h3>${escapeHtml(item.title)}</h3>`,
        item.meta ? `<p class="card-meta">${escapeHtml(item.meta)}</p>` : '',
        item.notes ? `<p class="card-notes">${escapeHtml(item.notes)}</p>` : '',
        paletteHtml,
        `<button type="button" class="pin-btn" data-pin-item="${escapeHtml(item.id)}" data-pin-label="${escapeHtml(item.title)}">Comment on this</button>`,
        '</div>',
        '</article>',
      ].join('')
    })
    .join('')

  const itemOptions = review.items
    .map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.title)}</option>`)
    .join('')

  const commentsHtml = review.comments
    .map((c) => {
      const targetTitle = c.itemId ? itemTitles.get(c.itemId) : ''
      return [
        `<li class="comment${c.resolved ? ' resolved' : ''}">`,
        '<div class="comment-head">',
        `<strong>${escapeHtml(c.author)}</strong>`,
        targetTitle ? `<span class="tag">${escapeHtml(targetTitle)}</span>` : '',
        c.resolved ? '<span class="tag">Resolved</span>' : '',
        '</div>',
        `<p>${escapeHtml(c.body)}</p>`,
        '</li>',
      ].join('')
    })
    .join('')

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(review.title)} — ${escapeHtml(review.projectTitle)}</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#f7f4ec;color:#18130f;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;line-height:1.5}
.wrap{max-width:1080px;margin:0 auto;padding:24px 16px 64px}
.head{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-start;gap:16px;padding-bottom:16px;border-bottom:1px solid #d4cdc0;margin-bottom:24px}
.eyebrow{font-size:12px;text-transform:uppercase;letter-spacing:.08em;color:#5c5347;margin:0 0 4px}
h1{margin:0 0 6px;font-size:28px;line-height:1.2}
.sub{margin:0;color:#5c5347;font-size:15px}
.pill{display:inline-flex;align-items:center;padding:6px 12px;border-radius:999px;font-size:13px;font-weight:700;border:2px solid ${statusColor};color:${statusColor};background:#fff}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:16px;margin-bottom:32px}
.card{background:#fff;border:1px solid #d4cdc0;border-radius:10px;overflow:hidden;display:flex;flex-direction:column}
.card-img{width:100%;aspect-ratio:16/10;object-fit:cover;background:#e8e2d5;display:block}
.card-body{padding:14px;display:flex;flex-direction:column;gap:8px;flex:1}
.card-sub{font-size:12px;font-weight:600;color:#5c5347;text-transform:uppercase}
.card h3{margin:0;font-size:17px}
.card-meta{margin:0;font-size:13px;color:#5c5347}
.card-notes{margin:0;font-size:14px}
.swatches{display:flex;gap:6px;flex-wrap:wrap}
.swatch{width:24px;height:24px;border-radius:4px;border:1px solid rgba(0,0,0,.18)}
.pin-btn{margin-top:auto;align-self:flex-start;padding:6px 10px;border-radius:6px;border:1px solid #8a8173;background:#f7f4ec;color:#18130f;font-size:13px;font-weight:600;cursor:pointer}
.panel-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:20px}
.box{background:#fff;border:1px solid #d4cdc0;border-radius:10px;padding:16px}
.box h2{margin:0 0 12px;font-size:18px}
label{display:flex;flex-direction:column;gap:4px;font-size:14px;font-weight:600;margin-bottom:10px}
input,textarea,select{font:inherit;padding:8px 10px;border:1px solid #8a8173;border-radius:6px;background:#fff;color:#18130f}
textarea{min-height:76px;resize:vertical}
.actions{display:flex;flex-wrap:wrap;gap:10px;margin-top:8px}
button.primary{background:#135c36;color:#fff;border:0;padding:10px 16px;border-radius:6px;font-weight:700;cursor:pointer;min-height:44px}
button.warn{background:#963e12;color:#fff;border:0;padding:10px 16px;border-radius:6px;font-weight:700;cursor:pointer;min-height:44px}
button.dark{background:#18130f;color:#fff;border:0;padding:10px 16px;border-radius:6px;font-weight:700;cursor:pointer;min-height:44px}
.comments{list-style:none;padding:0;margin:0 0 16px;display:flex;flex-direction:column;gap:10px}
.comment{border:1px solid #e2dccf;border-radius:8px;padding:10px 12px;background:#faf8f3}
.comment.resolved{opacity:.65}
.comment-head{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:4px}
.comment p{margin:0;font-size:14px}
.tag{font-size:11px;padding:2px 8px;border-radius:999px;background:#e8e2d5;color:#18130f;font-weight:600}
.msg{margin:8px 0 0;font-size:14px;font-weight:600;color:#135c36}
</style>
</head>
<body>
<div class="wrap">
  <header class="head">
    <div>
      <p class="eyebrow">${escapeHtml(review.projectTitle)} · v${review.version}</p>
      <h1>${escapeHtml(review.title)}</h1>
      ${review.subtitle ? `<p class="sub">${escapeHtml(review.subtitle)}</p>` : ''}
      ${review.notes ? `<p class="sub">${escapeHtml(review.notes)}</p>` : ''}
    </div>
    <span id="approval-pill" class="pill">${escapeHtml(statusText)}</span>
  </header>

  <section class="grid" aria-label="Review items">
    ${cardsHtml || '<p>No items in this review yet.</p>'}
  </section>

  <div class="panel-grid">
    <section class="box" aria-label="Approval">
      <h2>Client approval</h2>
      <label>Your name
        <input id="reviewer-name" type="text" placeholder="e.g. Alex (Client)" value="${escapeHtml(review.approval.by ?? '')}">
      </label>
      <label>Approval note (optional)
        <textarea id="approval-note" placeholder="Any final sign-off note or change summary...">${escapeHtml(review.approval.note ?? '')}</textarea>
      </label>
      <div class="actions">
        <button id="btn-approve" type="button" class="primary">Approve</button>
        <button id="btn-changes" type="button" class="warn">Request changes</button>
      </div>
      <p id="approval-msg" class="msg" role="status"></p>
    </section>

    <section class="box" aria-label="Comments">
      <h2>Comments</h2>
      <ul id="comment-list" class="comments">
        ${commentsHtml || '<li class="comment"><p>No comments yet.</p></li>'}
      </ul>
      <form id="comment-form">
        <label>Your name
          <input id="comment-author" type="text" required placeholder="e.g. Alex">
        </label>
        ${
          review.items.length > 0
            ? `<label>Item (optional)<select id="comment-item"><option value="">General note</option>${itemOptions}</select></label>`
            : ''
        }
        <label>Comment
          <textarea id="comment-body" required placeholder="Share feedback on framing, color, or pacing..."></textarea>
        </label>
        <button type="submit" class="dark">Post comment</button>
      </form>
      <p id="comment-msg" class="msg" role="status"></p>
    </section>
  </div>
</div>
<script>
(function(){
  var commentUrl = ${JSON.stringify(commentUrl)};
  var decisionUrl = ${JSON.stringify(decisionUrl)};
  var nameInput = document.getElementById('reviewer-name');
  var authorInput = document.getElementById('comment-author');
  var itemSelect = document.getElementById('comment-item');
  var bodyInput = document.getElementById('comment-body');
  var commentList = document.getElementById('comment-list');
  var approvalPill = document.getElementById('approval-pill');
  var approvalMsg = document.getElementById('approval-msg');
  var commentMsg = document.getElementById('comment-msg');

  document.querySelectorAll('[data-pin-item]').forEach(function(btn){
    btn.addEventListener('click', function(){
      if(itemSelect){ itemSelect.value = btn.getAttribute('data-pin-item') || ''; }
      if(bodyInput){ bodyInput.focus(); }
    });
  });

  function sendDecision(status){
    var by = (nameInput && nameInput.value.trim()) || (authorInput && authorInput.value.trim()) || 'Client';
    var noteEl = document.getElementById('approval-note');
    var note = noteEl ? noteEl.value.trim() : '';
    fetch(decisionUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: status, by: by, note: note })
    }).then(function(r){ return r.json(); }).then(function(data){
      if(!data || !data.approval) return;
      var label = data.approval.status === 'approved'
        ? '✓ Approved by ' + (data.approval.by || 'Client')
        : 'Changes requested by ' + (data.approval.by || 'Client');
      if(approvalPill){ approvalPill.textContent = label; }
      if(approvalMsg){ approvalMsg.textContent = 'Decision saved: ' + label; }
    });
  }

  var btnApprove = document.getElementById('btn-approve');
  var btnChanges = document.getElementById('btn-changes');
  if(btnApprove) btnApprove.addEventListener('click', function(){ sendDecision('approved'); });
  if(btnChanges) btnChanges.addEventListener('click', function(){ sendDecision('changes-requested'); });

  var form = document.getElementById('comment-form');
  if(form){
    form.addEventListener('submit', function(e){
      e.preventDefault();
      var author = (authorInput && authorInput.value.trim()) || 'Client';
      var body = (bodyInput && bodyInput.value.trim()) || '';
      var itemId = itemSelect ? itemSelect.value : '';
      if(!body) return;
      if(nameInput && !nameInput.value.trim()) nameInput.value = author;
      fetch(commentUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ author: author, body: body, itemId: itemId || undefined })
      }).then(function(r){ return r.json(); }).then(function(data){
        if(!data || !Array.isArray(data.comments)) return;
        bodyInput.value = '';
        commentMsg.textContent = 'Comment posted.';
        var li = document.createElement('li');
        li.className = 'comment';
        var h = document.createElement('div');
        h.className = 'comment-head';
        var st = document.createElement('strong');
        st.textContent = author;
        h.appendChild(st);
        var p = document.createElement('p');
        p.textContent = body;
        li.appendChild(h);
        li.appendChild(p);
        if(commentList.children.length === 1 && commentList.textContent.trim() === 'No comments yet.'){
          commentList.innerHTML = '';
        }
        commentList.appendChild(li);
      });
    });
  }
})();
</script>
</body>
</html>`
}

export function createClientReviewStore(options = {}) {
  const dataDir = options.dataDir ? path.resolve(options.dataDir) : null
  /** @type {Map<string, any>} */
  const reviews = new Map()

  async function load(reviewId) {
    const existing = reviews.get(reviewId)
    if (existing) return existing
    if (!dataDir) return null
    try {
      const raw = await readFile(path.join(dataDir, 'reviews', `${reviewId}.json`), 'utf8')
      const parsed = JSON.parse(raw)
      reviews.set(reviewId, parsed)
      return parsed
    } catch {
      return null
    }
  }

  async function persist(review) {
    reviews.set(review.reviewId, review)
    if (!dataDir) return
    const dir = path.join(dataDir, 'reviews')
    await mkdir(dir, { recursive: true })
    await writeFile(path.join(dir, `${review.reviewId}.json`), JSON.stringify(review), 'utf8')
  }

  function toPublic(review, baseOrigin) {
    return {
      reviewId: review.reviewId,
      token: review.token,
      version: review.version,
      kind: review.kind,
      projectTitle: review.projectTitle,
      title: review.title,
      ...(review.subtitle ? { subtitle: review.subtitle } : {}),
      ...(review.notes ? { notes: review.notes } : {}),
      createdAt: review.createdAt,
      updatedAt: review.updatedAt,
      url: `${baseOrigin}/reviews/${encodeURIComponent(review.reviewId)}/v/${encodeURIComponent(review.token)}`,
      items: review.items,
      comments: review.comments,
      approval: review.approval,
    }
  }

  async function publish(body, baseOrigin) {
    const now = new Date().toISOString()
    const existing = body.reviewId ? await load(String(body.reviewId)) : null
    const reviewId = existing ? existing.reviewId : randomToken(12)
    const token = existing ? existing.token : randomToken(16)
    const version = existing ? existing.version + 1 : 1
    const items = Array.isArray(body.items)
      ? body.items.map((item, idx) => ({
          id: String(item.id ?? `item-${idx}`),
          title: String(item.title ?? `Item ${idx + 1}`),
          ...(item.subtitle ? { subtitle: String(item.subtitle) } : {}),
          ...(item.notes ? { notes: String(item.notes) } : {}),
          ...(item.meta ? { meta: String(item.meta) } : {}),
          ...(item.imageDataUrl ? { imageDataUrl: String(item.imageDataUrl) } : {}),
          ...(Array.isArray(item.palette) ? { palette: item.palette.map(String) } : {}),
        }))
      : []

    const review = {
      reviewId,
      token,
      version,
      kind: ['mood-board', 'storyboard', 'shot-list', 'quote'].includes(body.kind)
        ? body.kind
        : 'mood-board',
      projectId: String(body.projectId ?? ''),
      sourceId: String(body.sourceId ?? ''),
      projectTitle: String(body.projectTitle ?? 'Project'),
      title: String(body.title ?? 'Client review'),
      ...(body.subtitle ? { subtitle: String(body.subtitle) } : {}),
      ...(body.notes ? { notes: String(body.notes) } : {}),
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now,
      items,
      comments: existing ? existing.comments : [],
      approval: { status: 'pending' },
    }
    await persist(review)
    return toPublic(review, baseOrigin)
  }

  async function getStatus(reviewId, baseOrigin) {
    const review = await load(reviewId)
    if (!review) return null
    return toPublic(review, baseOrigin)
  }

  async function renderPage(reviewId, token, baseOrigin) {
    const review = await load(reviewId)
    if (!review || review.token !== token) return null
    return renderClientReviewPage(review, baseOrigin)
  }

  async function addComment(reviewId, token, input, baseOrigin) {
    const review = await load(reviewId)
    if (!review || review.token !== token) return null
    const body = String(input?.body ?? '').trim()
    if (!body) return toPublic(review, baseOrigin)
    const now = new Date().toISOString()
    review.comments.push({
      id: randomToken(9),
      ...(input?.itemId ? { itemId: String(input.itemId) } : {}),
      author: String(input?.author ?? 'Client').trim() || 'Client',
      body,
      createdAt: now,
      resolved: false,
    })
    review.updatedAt = now
    await persist(review)
    return toPublic(review, baseOrigin)
  }

  async function setDecision(reviewId, token, input, baseOrigin) {
    const review = await load(reviewId)
    if (!review || review.token !== token) return null
    const status = input?.status === 'approved' ? 'approved' : 'changes-requested'
    const now = new Date().toISOString()
    review.approval = {
      status,
      by: String(input?.by ?? 'Client').trim() || 'Client',
      ...(input?.note ? { note: String(input.note).trim() } : {}),
      updatedAt: now,
    }
    review.updatedAt = now
    await persist(review)
    return toPublic(review, baseOrigin)
  }

  async function setCommentResolved(reviewId, commentId, resolved, baseOrigin) {
    const review = await load(reviewId)
    if (!review) return null
    const target = review.comments.find((c) => c.id === commentId)
    if (target) {
      target.resolved = Boolean(resolved)
      review.updatedAt = new Date().toISOString()
      await persist(review)
    }
    return toPublic(review, baseOrigin)
  }

  return {
    publish,
    getStatus,
    renderPage,
    addComment,
    setDecision,
    setCommentResolved,
  }
}
