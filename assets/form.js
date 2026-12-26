// 4ページ共通：スライド・ASINの行・確認画面・送信
// 各ページは最後に setupForm({ service, state }) を呼ぶ。state() は今の入力から
// { ready, sub, total, unit, rows: [[見出し, 値]...], data: {送る中身} } を返す。

// 裏側（Apps Script のウェブアプリ）。手順は points/README.md
const ENDPOINT = "https://script.google.com/macros/s/AKfycbzQVo-TtkXrdsifFiNwyUdzfwNixKn1VWPahGSq6s88U3tHFyFE9iVSh53ZwtTi3r04/exec";
const ASIN = /^[A-Z0-9]{10}$/;
const $ = id => document.getElementById(id);
const form = $("form");
const changed = () => form.dispatchEvent(new Event("input"));

/* スライド */
(() => {
  const track = $("track");
  if (!track) return;
  const slides = [...track.children];
  const dots = $("dots");
  const current = () => Math.round(track.scrollLeft / track.clientWidth);
  const go = i => track.scrollTo({ left: ((i + slides.length) % slides.length) * track.clientWidth });
  slides.forEach((_, i) => {
    const b = document.createElement("button");
    b.type = "button"; b.setAttribute("aria-label", `${i + 1}枚目`);
    b.onclick = () => go(i);
    dots.append(b);
  });
  const paint = () => [...dots.children].forEach((d, i) => d.setAttribute("aria-current", i === current()));
  track.addEventListener("scroll", () => requestAnimationFrame(paint));
  document.querySelectorAll(".nav").forEach(b => b.onclick = () => go(current() + +b.dataset.dir));
  paint();
  const timer = setInterval(() => go(current() + 1), 6000);
  track.closest(".slider").addEventListener("pointerenter", () => clearInterval(timer));
})();

/* ASINの行。qty: true で数量欄を付ける */
function asinRows({ qty = false } = {}) {
  const box = $("ids");
  function add(value = "") {
    const row = document.createElement("div");
    row.className = "id-row";
    row.innerHTML = `<input class="asin" type="text" inputmode="latin" spellcheck="false" aria-label="ASIN" placeholder="B0ABCD1234" maxlength="10" style="text-transform:uppercase">
      ${qty ? `<input class="qty" type="number" min="1" step="1" inputmode="numeric" aria-label="数量" placeholder="数量">` : ""}
      <span class="count"></span>
      <button type="button" class="icon-btn" aria-label="この商品を消す">×</button>`;
    const input = row.querySelector(".asin");
    input.value = value;
    // 複数行を貼り付けたら行を分ける（数量つきのときはタブ・空白の後ろを数量として読む）
    input.addEventListener("paste", e => {
      const lines = e.clipboardData.getData("text").split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      if (lines.length < 2 && !(qty && /\s/.test(lines[0] || ""))) return;
      e.preventDefault();
      lines.forEach((l, i) => {
        const [a, n] = l.split(/\s+/);
        const target = i === 0 ? row : add(a).closest(".id-row");
        target.querySelector(".asin").value = a;
        if (qty && n) target.querySelector(".qty").value = n;
      });
      changed();
    });
    row.querySelector(".icon-btn").onclick = () => {
      if (box.children.length > 1) row.remove();
      else row.querySelectorAll("input").forEach(i => i.value = "");
      changed();
    };
    box.append(row);
    return input;
  }
  $("add").onclick = () => { add().focus(); changed(); };
  add();

  // 戻り値：正しい行と、直す必要がある行の数
  return function check() {
    const seen = new Set();
    const items = [];
    let bad = 0;
    for (const row of box.children) {
      const v = row.querySelector(".asin").value.trim().toUpperCase();
      const n = qty ? Number(row.querySelector(".qty").value) : 1;
      const count = row.querySelector(".count");
      row.classList.remove("ok", "bad");
      if (!v) { count.textContent = ""; continue; }
      const dup = seen.has(v);
      seen.add(v);
      const okQty = !qty || (Number.isInteger(n) && n > 0);
      const good = ASIN.test(v) && !dup && okQty;
      row.classList.add(good ? "ok" : "bad");
      count.textContent = dup ? "重複" : !ASIN.test(v) ? `${v.length}/10` : !okQty ? "数量" : "OK";
      if (good) items.push(qty ? { asin: v, qty: n } : v); else bad++;
    }
    return { items, bad };
  };
}

/* 入力の監視・確認画面・送信 */
function setupForm({ service, state }) {
  const email = $("email");
  const submit = $("submit");
  // 管理画面のリンクに ?email= が付いていれば最初から埋める
  const pre = new URLSearchParams(location.search).get("email");
  if (pre) email.value = pre;

  const update = () => {
    const s = state();
    $("count-text").textContent = s.sub;
    $("total").innerHTML = `${s.total.toLocaleString()}<small>${s.unit}</small>`;
    submit.disabled = !(email.validity.valid && email.value && s.ready);
  };
  form.addEventListener("input", update);
  form.addEventListener("change", update);
  update();

  const payload = () => ({ service, email: email.value.trim(), website: form.website.value, ...state().data });
  const dialog = $("confirm");

  form.addEventListener("submit", e => {
    e.preventDefault();
    if (submit.disabled) return;
    const dl = $("confirm-list");
    dl.replaceChildren();
    [["メール", email.value.trim()], ...state().rows].forEach(([k, v]) => {
      const dt = document.createElement("dt"), dd = document.createElement("dd");
      dt.textContent = k; dd.textContent = v;
      dl.append(dt, dd);
    });
    dialog.showModal();
  });
  $("back").onclick = () => dialog.close();
  $("send").onclick = async () => {
    const btn = $("send");
    btn.disabled = true; btn.textContent = "送信中…";
    let retry = "\n時間をおいてもう一度お試しください。";
    try {
      // text/plain にすると Apps Script へ送るときに事前確認の通信が要らない
      if (ENDPOINT) {
        const res = await fetch(ENDPOINT, { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify(payload()) });
        const out = await res.json();
        if (out.message) retry = ""; // 上限や残高不足は、待っても通らない
        if (!out.ok) throw new Error(out.message || "送信に失敗しました");
      }
      dialog.close();
      form.hidden = true;
      $("done").hidden = false;
      $("done").scrollIntoView({ block: "center" });
    } catch (err) {
      alert(err.message + retry);
      btn.disabled = false; btn.textContent = btn.dataset.label || "申請する";
    }
  };
}
