import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cfg = window.GUESS_CONFIG;
const $ = (id) => document.getElementById(id);
if (!cfg?.supabaseUrl || !cfg?.supabaseAnonKey || cfg.supabaseAnonKey.includes("PASTE_")) {
  $("login-error").textContent = "站点尚未配置 Supabase publishable key。";
  throw new Error("Missing public Supabase configuration");
}
const supabase = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
let state, timer, presenceChannel, online = new Set();
const call = async (action, body = {}) => {
  // Send both headers explicitly. This avoids a gateway compatibility issue
  // where the functions helper can omit `apikey` for newer publishable keys.
  const { data: { session } } = await supabase.auth.getSession();
  const response = await fetch(`${cfg.supabaseUrl}/functions/v1/game-api`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: cfg.supabaseAnonKey,
      Authorization: `Bearer ${session?.access_token || cfg.supabaseAnonKey}`,
    },
    body: JSON.stringify({ action, ...body }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.error) throw new Error(data?.error || `请求失败（${response.status}）`);
  return data;
};
const text = (value) => String(value ?? "");
function message(item) {
  const el = document.createElement("article");
  const mine = item.sender_id === state.me.id;
  el.className = `message ${item.kind === "system" ? "system" : mine ? "mine" : ""}`;
  el.innerHTML = `<div class="meta">${item.kind === "system" ? "系统" : mine ? "我" : state.other?.nickname || "对方"}</div>`;
  const content = document.createElement("div"); content.textContent = item.content; el.append(content); return el;
}
function render(next) {
  state = next; const g = state.game;
  $("game-name").textContent = cfg.gameName || "你是谁？";
  $("me-name").textContent = state.me.nickname; $("other-name").textContent = state.other?.nickname || "等待玩家 B";
  $("me-score").textContent = state.scores[state.me.slot] || 0; $("other-score").textContent = state.other ? state.scores[state.other.slot] || 0 : 0;
  $("me-online").classList.toggle("online", online.has(state.me.id)); $("other-online").classList.toggle("online", Boolean(state.other) && online.has(state.other.id));
  $("category").textContent = g?.category || "等待开始"; $("opponent-identity").textContent = g?.opponent_identity || "—";
  const active = g?.status === "active", freeMode = g?.mode === "free", isTurn = active && g.asker_id === state.me.id, canAct = active && (freeMode || isTurn);
  $("turn").textContent = !state.ready ? "已登录；等待另一位受邀玩家加入。" : !g ? "暂无进行中的游戏；任一玩家可开始。" : g.status === "finished" ? `本局结束：${g.winner_id === state.me.id ? "你获胜！" : g.winner_id ? `${state.other.nickname} 获胜` : "已认输"}` : freeMode ? "自由对话模式：双方可随时提问、回答或猜测" : isTurn ? "轮到你提问或猜测身份" : `等待 ${state.other.nickname} 操作`;
  const canStart = state.ready && (!g || g.status === "finished");
  $("start").hidden = !canStart; $("category-picker").hidden = !canStart; $("mode-picker").hidden = !canStart; $("again").hidden = !state.ready || !g || g.status !== "finished";
  ["message-input", "guess", "surrender"].forEach((id) => $(id).disabled = !canAct);
  document.querySelectorAll("#quick button").forEach(b => b.disabled = freeMode ? !active : !active || isTurn || g?.stage !== "answer");
  const box = $("messages"); box.replaceChildren(...state.messages.map(message)); box.scrollTop = box.scrollHeight;
}
async function refresh() { try { render(await call("state")); $("status").textContent = "已同步"; } catch (e) { $("status").textContent = `连接失败：${e.message || "请刷新后重试"}`; console.error(e); } }
async function act(action, body) { try { render(await call(action, body)); } catch (e) { alert(e.message || "操作失败"); } }
$("login-form").addEventListener("submit", async (e) => { e.preventDefault(); $("login-error").textContent = ""; const { error } = await supabase.auth.signInWithPassword({ email: $("email").value, password: $("password").value }); if (error) $("login-error").textContent = error.message; else boot(); });
$("logout").onclick = async () => { await supabase.auth.signOut(); clearInterval(timer); location.reload(); };
$("message-form").addEventListener("submit", async (e) => { e.preventDefault(); const input = $("message-input"); if (input.value.trim()) { await act("message", { content: input.value.trim() }); input.value = ""; } });
$("quick").onclick = (e) => { if (e.target.dataset.answer) act("answer", { content: e.target.dataset.answer }); };
$("guess").onclick = () => $("guess-dialog").showModal();
$("submit-guess").onclick = (e) => { e.preventDefault(); const value = $("guess-input").value.trim(); if (value) { $("guess-dialog").close(); $("guess-input").value = ""; act("guess", { guess: value }); } };
$("surrender").onclick = () => { if (confirm("确定认输本局？")) act("surrender"); };
const gameOptions = () => ({ category: $("start-category").value, mode: $("start-mode").value });
$("start").onclick = () => act("start", gameOptions());
$("again").onclick = () => act("start", gameOptions());
async function boot() {
  const { data: { session } } = await supabase.auth.getSession(); if (!session) return;
  $("login").hidden = true; $("game").hidden = false; await refresh();
  presenceChannel = supabase.channel("guess-presence", { config: { presence: { key: session.user.id } } }).on("presence", { event: "sync" }, () => { online = new Set(Object.keys(presenceChannel.presenceState())); if (state) render(state); }).subscribe(async status => { if (status === "SUBSCRIBED") await presenceChannel.track({ online_at: new Date().toISOString() }); });
  timer = setInterval(refresh, 3500);
}
boot();
