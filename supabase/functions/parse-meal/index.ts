// Marry Me - Supabase Edge Function: parse-meal
// Accepts Korean natural-language text or voice audio (base64) and returns structured meal items.
// Primary provider: OpenAI (OPENAI_API_KEY)
// Optional Secrets:
//   OPENAI_MODEL (default: gpt-4o-mini)
//   OPENAI_TRANSCRIBE_MODEL (default: gpt-4o-mini-transcribe, fallback: whisper-1)
//   AI_DAILY_LIMIT (default: 30)

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const DAILY_LIMIT = Math.max(1, Number(Deno.env.get("AI_DAILY_LIMIT") || "30"));
const OPENAI_MODEL = (Deno.env.get("OPENAI_MODEL") || "gpt-4o-mini").trim();
const OPENAI_TRANSCRIBE_MODEL = (Deno.env.get("OPENAI_TRANSCRIBE_MODEL") || "gpt-4o-mini-transcribe").trim();

const rateMap = new Map<string, number>();

function jsonRes(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json; charset=utf-8" },
  });
}

function todayKey() {
  return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

interface FoodHint {
  name: string;
  unit: string;
  kcal: number;
  p: number;
  c: number;
  f: number;
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const cleaned = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function extFromMime(mime: string): string {
  const m = mime.toLowerCase();
  if (m.includes("mp4") || m.includes("m4a") || m.includes("aac")) return "m4a";
  if (m.includes("mpeg") || m.includes("mp3")) return "mp3";
  if (m.includes("ogg") || m.includes("opus")) return "ogg";
  if (m.includes("wav")) return "wav";
  return "webm";
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 15000): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function transcribeWithOpenAI(
  apiKey: string,
  audioBase64: string,
  mimeType: string,
): Promise<{ text?: string; error?: string; status?: number }> {
  const bytes = base64ToBytes(audioBase64);
  const ext = extFromMime(mimeType);
  const models = Array.from(new Set([OPENAI_TRANSCRIBE_MODEL, "whisper-1"]));

  let lastStatus = 502;
  let lastMsg = "";

  for (const model of models) {
    const form = new FormData();
    form.append("file", new Blob([bytes], { type: mimeType || "audio/webm" }), `voice.${ext}`);
    form.append("model", model);
    form.append("language", "ko");

    try {
      const res = await fetchWithTimeout(
        "https://api.openai.com/v1/audio/transcriptions",
        {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}` },
          body: form,
        },
        15000,
      );

      if (res.ok) {
        const data = await res.json();
        const transcript = String(data?.text || "").trim();
        return { text: transcript };
      }

      lastStatus = res.status;
      const errText = await res.text();
      console.error(`OpenAI transcribe error (${model}, ${res.status}):`, errText);
      try {
        const ej = JSON.parse(errText);
        lastMsg = String(ej?.error?.message || "");
      } catch {
        lastMsg = errText.slice(0, 140);
      }

      if (res.status === 401 || res.status === 403) break;
      if (res.status === 429 && /insufficient_quota|billing/i.test(errText)) break;
    } catch (err) {
      console.error(`OpenAI transcribe fetch error (${model}):`, err);
      lastStatus = 504;
      lastMsg = err instanceof Error && err.name === "AbortError" ? "음성 인식 시간 초과" : String(err);
    }
  }

  return { error: lastMsg, status: lastStatus };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return jsonRes({ error: "POST 요청만 지원합니다." }, 405);
  }

  const openaiKey = (Deno.env.get("OPENAI_API_KEY") || "").trim();
  if (!openaiKey) {
    return jsonRes({ error: "서버에 OPENAI_API_KEY가 설정되지 않았어요." }, 500);
  }

  let payload: {
    token?: string;
    text?: string;
    audioBase64?: string;
    mimeType?: string;
    defaultMeal?: string;
    foods?: FoodHint[];
  };
  try {
    payload = await req.json();
  } catch {
    return jsonRes({ error: "잘못된 요청 형식이에요." }, 400);
  }

  const token = String(payload.token || "").trim();
  if (!token) {
    return jsonRes({ error: "로그인이 필요해요." }, 401);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: sessionRow, error: sessErr } = await admin
    .from("member_sessions")
    .select("member_id")
    .eq("token", token)
    .maybeSingle();

  if (sessErr || !sessionRow?.member_id) {
    return jsonRes({ error: "세션이 만료되었어요. 다시 로그인해 주세요." }, 401);
  }

  const memberId = String(sessionRow.member_id);
  const rKey = `${memberId}:${todayKey()}`;
  const used = rateMap.get(rKey) || 0;
  if (used >= DAILY_LIMIT) {
    return jsonRes({ error: `오늘 AI 기록 한도(${DAILY_LIMIT}회)를 모두 사용했어요.` }, 429);
  }

  let text = String(payload.text || "").trim().slice(0, 500);
  const audioBase64 = String(payload.audioBase64 || "").trim();
  const mimeType = String(payload.mimeType || "audio/webm").split(";")[0].trim();
  const defaultMeal = ["b", "l", "d", "s"].includes(String(payload.defaultMeal))
    ? String(payload.defaultMeal)
    : "l";

  if (!text && !audioBase64) {
    return jsonRes({ error: "먹은 내용을 입력하거나 음성으로 말해 주세요." }, 400);
  }
  if (audioBase64.length > 4_000_000) {
    return jsonRes({ error: "음성 길이가 너무 길어요. 20초 이내로 짧게 말해 주세요." }, 400);
  }

  // 1. Transcribe voice if audio is included
  let spokenText = "";
  if (audioBase64) {
    const tr = await transcribeWithOpenAI(openaiKey, audioBase64, mimeType);
    if (tr.error) {
      if (tr.status === 401 || tr.status === 403) {
        return jsonRes({ error: "OpenAI API 키를 확인해 주세요." }, 502);
      }
      if (tr.status === 429 && /insufficient_quota|billing/i.test(tr.error)) {
        return jsonRes({ error: "OpenAI 크레딧이 부족해요. 결제 잔액을 확인해 주세요." }, 429);
      }
      return jsonRes({ error: "음성을 인식하지 못했어요. 다시 말해 주세요." }, 502);
    }
    spokenText = (tr.text || "").trim();
    if (!spokenText && !text) {
      return jsonRes({ error: "음성에서 내용을 듣지 못했어요. 조금 더 크게 말해 주세요." }, 422);
    }
  }

  const combinedInput = spokenText && text
    ? `${spokenText} (메모: ${text})`
    : (spokenText || text);

  const foodsList = Array.isArray(payload.foods) ? payload.foods.slice(0, 30) : [];
  const foodsContext = foodsList.length
    ? foodsList
        .map((f) => `- ${f.name} (${f.unit}): ${f.kcal}kcal, 단백질 ${f.p}g, 탄수화물 ${f.c}g, 지방 ${f.f}g`)
        .join("\n")
    : "(저장된 음식 없음)";

  const systemPrompt = `당신은 한국어 다이어트 식단 분석기입니다.
사용자가 말하거나 입력한 내용을 분석해서 아래 JSON 형식으로만 답하세요. 마크다운이나 설명은 절대 붙이지 마세요.

반환 JSON 형식:
{
  "transcript": "입력 또는 인식된 한국어 문장",
  "items": [
    { "meal": "b|l|d|s", "name": "음식명", "label": "분량", "kcal": 숫자, "p": 숫자, "c": 숫자, "f": 숫자 }
  ]
}

규칙:
1. meal은 반드시 "b"(아침), "l"(점심), "d"(저녁), "s"(간식) 중 하나입니다. 끼니 언급이 없으면 "${defaultMeal}"을 쓰세요.
2. 아래 "사용자 저장 음식"에 해당하는 음식이면 그 영양성분을 기준으로 수량에 맞게 계산하세요.
3. 저장 목록에 없는 일반 한국 음식/간식/음료는 한국 1인분 기준 칼로리와 탄단지를 현실적으로 추정하세요.
4. "반 그릇", "2팩", "1개" 같은 분량 표현을 label과 영양성분에 반영하세요.
5. transcript에는 사용자가 입력하거나 말한 한국어 문장을 깔끔하게 정리해서 넣으세요.

사용자 저장 음식:
${foodsContext}`;

  const modelQueue = Array.from(new Set([OPENAI_MODEL, "gpt-4o-mini", "gpt-4.1-mini"]));
  let lastStatus = 502;
  let lastReason = "";
  let quotaError = false;

  for (const model of modelQueue) {
    try {
      const res = await fetchWithTimeout(
        "https://api.openai.com/v1/chat/completions",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${openaiKey}`,
          },
          body: JSON.stringify({
            model,
            temperature: 0.2,
            max_tokens: 1024,
            response_format: { type: "json_object" },
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: `먹은 내용: ${combinedInput}` },
            ],
          }),
        },
        15000,
      );

      if (!res.ok) {
        lastStatus = res.status;
        const errBody = await res.text();
        console.error(`OpenAI chat error (${model}, ${res.status}):`, errBody);
        if (/insufficient_quota|billing/i.test(errBody)) quotaError = true;
        try {
          const ej = JSON.parse(errBody);
          lastReason = String(ej?.error?.message || "").slice(0, 140);
        } catch {
          lastReason = errBody.slice(0, 140);
        }

        if (res.status === 401 || res.status === 403 || quotaError) break;
        if (res.status === 404 || res.status === 429 || res.status >= 500) {
          await new Promise((r) => setTimeout(r, 400));
          continue;
        }
        break;
      }

      const oJson = await res.json();
      const rawText = oJson?.choices?.[0]?.message?.content;
      if (!rawText) {
        return jsonRes({ error: "음식을 인식하지 못했어요. 조금 더 자세히 입력해 주세요." }, 422);
      }

      const parsed = extractJsonObject(rawText);
      if (!parsed) {
        console.error("Unparseable JSON from OpenAI:", rawText);
        return jsonRes({ error: "분석 결과를 읽지 못했어요. 다시 시도해 주세요." }, 500);
      }

      const items = Array.isArray(parsed.items)
        ? parsed.items
            .filter((it: Record<string, unknown>) => it && String(it.name || "").trim())
            .slice(0, 15)
            .map((it: Record<string, unknown>) => ({
              meal: ["b", "l", "d", "s"].includes(String(it.meal)) ? String(it.meal) : defaultMeal,
              name: String(it.name).trim().slice(0, 40),
              label: String(it.label || "1인분").trim().slice(0, 30),
              kcal: Math.max(0, Math.round(Number(it.kcal) || 0)),
              p: Math.max(0, Math.round((Number(it.p) || 0) * 10) / 10),
              c: Math.max(0, Math.round((Number(it.c) || 0) * 10) / 10),
              f: Math.max(0, Math.round((Number(it.f) || 0) * 10) / 10),
            }))
        : [];

      rateMap.set(rKey, used + 1);

      return jsonRes({
        transcript: String(parsed.transcript || combinedInput || "").trim(),
        items,
      });
    } catch (err) {
      console.error(`parse-meal OpenAI fetch error (${model}):`, err);
      lastStatus = 504;
      lastReason = err instanceof Error && err.name === "AbortError"
        ? "응답 시간이 초과되었어요"
        : (err instanceof Error ? err.message : String(err));
      break;
    }
  }

  if (lastStatus === 401 || lastStatus === 403) {
    return jsonRes({ error: "OpenAI API 키를 확인해 주세요. Supabase Secrets 설정이 필요해요." }, 502);
  }
  if (quotaError) {
    return jsonRes({ error: "OpenAI 크레딧이 부족해요. OpenAI 결제 페이지에서 잔액을 확인해 주세요." }, 429);
  }
  if (lastStatus === 429) {
    return jsonRes({ error: "요청이 잠시 몰렸어요. 1분 뒤 다시 시도해 주세요." }, 429);
  }
  if (lastStatus >= 500) {
    return jsonRes({ error: "지금 AI 서버가 잠시 불안정해요. 잠시 후 다시 눌러 주세요." }, 503);
  }
  return jsonRes({ error: `AI 분석 오류 (${lastStatus}${lastReason ? `: ${lastReason}` : ""})` }, 502);
});
