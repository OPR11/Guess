import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const headers = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Content-Type": "application/json" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const clientFrom = (req: Request) => createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") || "" } } });
const fail = (message: string, status = 400) => { throw Object.assign(new Error(message), { status }); };
const CATEGORIES = ["动物", "家电", "水果", "食物", "身体部位", "饮料甜品"];
const MODES = ["turn", "free"];
async function identities(category: string) {
  const key = Deno.env.get("DEEPSEEK_API_KEY"); if (!key) fail("服务器未配置 DeepSeek 密钥", 500);
  const prompt = `生成一轮中文“猜自己身份”游戏题目。题库类别必须且只能是“${category}”。返回严格 JSON：category,player_a_identity,player_a_aliases,player_b_identity,player_b_aliases,difficulty。category 必须原样填写“${category}”。两个身份必须属于该类别、不同、常见、难度接近；别名数组可为空；不得输出解释。`;
  for (let i = 0; i < 3; i++) {
    const r = await fetch(`${Deno.env.get("DEEPSEEK_BASE_URL") || "https://api.deepseek.com"}/chat/completions`, { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify({ model: "deepseek-chat", response_format: { type: "json_object" }, messages: [{ role: "user", content: prompt }], temperature: 1.15 }) });
    if (!r.ok) continue; const parsed = JSON.parse((await r.json()).choices?.[0]?.message?.content || "{}");
    if (parsed.category === category && typeof parsed.player_a_identity === "string" && typeof parsed.player_b_identity === "string" && parsed.player_a_identity !== parsed.player_b_identity) return parsed;
  } fail("AI 出题失败，请稍后重试", 503);
}
async function state(me: any) {
  const [{ data: activeGame }, { data: latestFinished }, { data: players }, { data: allGames }] = await Promise.all([
    admin.from("games").select("*").eq("status", "active").maybeSingle(),
    admin.from("games").select("*").eq("status", "finished").order("ended_at", { ascending: false }).limit(1).maybeSingle(),
    admin.from("game_players").select("*"),
    admin.from("games").select("winner_id").eq("status", "finished"),
  ]);
  const game = activeGame || latestFinished;
  const other = players!.find((p: any) => p.user_id !== me.user_id); const scores: Record<string, number> = { A: 0, B: 0 };
  for (const row of allGames || []) { const p = players!.find((x: any) => x.user_id === row.winner_id); if (p) scores[p.slot]++; }
  let messages: any[] = [], opponent_identity: string | null = null;
  if (game) { const [{ data: secret }, { data: ms }] = await Promise.all([admin.from("game_secrets").select("*").eq("game_id", game.id).single(), admin.from("messages").select("*").eq("game_id", game.id).order("id")]); messages = ms || []; opponent_identity = me.slot === "A" ? secret.player_b_identity : secret.player_a_identity; }
  return { game: game && { ...game, opponent_identity }, me: { id: me.user_id, slot: me.slot, nickname: me.nickname }, other: other && { id: other.user_id, slot: other.slot, nickname: other.nickname }, ready: Boolean(other), scores, messages, online: [] };
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  try {
    const auth = clientFrom(req); const { data: { user } } = await auth.auth.getUser(); if (!user) fail("请先登录", 401);
    const { data: me, error: playerError } = await admin.from("game_players").select("*").eq("user_id", user!.id).maybeSingle();
    if (playerError) fail("读取受邀玩家名单失败", 500);
    if (!me) fail("此账号未获游戏授权", 403);
    const body = await req.json(); const action = body.action;
    if (action === "state") return json(await state(me));
    const { data: game } = await admin.from("games").select("*").eq("status", "active").maybeSingle();
    if (action === "start") {
      const category = String(body.category || ""); if (!CATEGORIES.includes(category)) fail("请选择指定题库类别");
      const mode = String(body.mode || "turn"); if (!MODES.includes(mode)) fail("请选择有效玩法");
      if ((await admin.from("game_players").select("user_id", { count: "exact", head: true })).count !== 2) fail("等待另一位受邀玩家加入", 409);
      if (game) return json(await state(me)); const q = await identities(category); const { data: created, error } = await admin.from("games").insert({ category: q.category, mode, asker_id: Math.random() < .5 ? me.user_id : (await admin.from("game_players").select("user_id").neq("user_id", me.user_id).single()).data!.user_id }).select().single(); if (error) throw error;
      await admin.from("game_secrets").insert({ game_id: created.id, player_a_identity: q.player_a_identity, player_a_aliases: q.player_a_aliases || [], player_b_identity: q.player_b_identity, player_b_aliases: q.player_b_aliases || [] }); await admin.from("messages").insert({ game_id: created.id, kind: "system", content: `新一局开始，类别：${q.category}`, turn: 1 }); return json(await state(me));
    }
    if (!game) fail("当前没有进行中的游戏");
    const freeMode = game.mode === "free"; const isAsker = game.asker_id === me.user_id;
    if (action === "message") { if (!freeMode && (!isAsker || game.stage !== "question")) fail("现在不能提问"); await admin.from("messages").insert({ game_id: game.id, sender_id: me.user_id, kind: "question", content: String(body.content).trim(), turn: game.turn }); if (!freeMode) await admin.from("games").update({ stage: "answer" }).eq("id", game.id); }
    else if (action === "answer") { if (!freeMode && (isAsker || game.stage !== "answer")) fail("现在不能回答"); const answer = String(body.content); if (!["是", "否", "不确定", "部分符合"].includes(answer)) fail("无效快捷回答"); await admin.from("messages").insert({ game_id: game.id, sender_id: me.user_id, kind: "answer", content: answer, turn: game.turn }); if (!freeMode) await admin.from("games").update({ asker_id: me.user_id, stage: "question", turn: game.turn + 1 }).eq("id", game.id); }
    else if (action === "guess") { if (!freeMode && !isAsker) fail("只能在你的提问回合猜测"); const { data: secret } = await admin.from("game_secrets").select("*").eq("game_id", game.id).single(); const target = me.slot === "A" ? secret.player_a_identity : secret.player_b_identity; const aliases = me.slot === "A" ? secret.player_a_aliases : secret.player_b_aliases; const guess = String(body.guess).trim(); const correct = [target, ...aliases].some((x: string) => x.toLowerCase() === guess.toLowerCase()); await admin.from("messages").insert({ game_id: game.id, sender_id: me.user_id, kind: "guess", content: guess, turn: game.turn }); if (correct) { await admin.from("games").update({ status: "finished", winner_id: me.user_id, ended_at: new Date().toISOString() }).eq("id", game.id); await admin.from("messages").insert({ game_id: game.id, kind: "system", content: `${me.nickname} 猜对了，获胜！双方身份已公布。`, turn: game.turn }); } else if (!freeMode) await admin.from("games").update({ asker_id: (await admin.from("game_players").select("user_id").neq("user_id", me.user_id).single()).data!.user_id, stage: "question", turn: game.turn + 1 }).eq("id", game.id); }
    else if (action === "surrender") { await admin.from("games").update({ status: "finished", winner_id: (await admin.from("game_players").select("user_id").neq("user_id", me.user_id).single()).data!.user_id, ended_at: new Date().toISOString() }).eq("id", game.id); }
    else fail("未知操作"); return json(await state(me));
  } catch (e) { return json({ error: e.message || "服务器错误" }, e.status || 500); }
});
