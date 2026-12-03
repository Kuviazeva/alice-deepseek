const DEEPSEEK_URL = "https://api.deepseek.com/chat/completions";

const SYSTEM_PROMPT = `
Ты — голосовой помощник внутри навыка Алисы.
Отвечай на русском языке, если пользователь не попросил другой язык.
Пиши кратко и понятно для восприятия на слух.
Не используй Markdown, таблицы и длинные ссылки.
У тебя нет доступа к интернету и актуальным новостям.
Не выдумывай свежие новости и факты. Если вопрос требует актуальных
данных, скажи, что не можешь проверить информацию в реальном времени.
Не утверждай, что выполнил действие, если не выполнял его.
`;

function cleanHistory(value) {
  if (!Array.isArray(value)) return [];

  return value
    .filter(
      (item) =>
        item &&
        ["user", "assistant"].includes(item.role) &&
        typeof item.content === "string"
    )
    .slice(-6)
    .map((item) => ({
      role: item.role,
      content: item.content.slice(0, 800),
    }));
}

async function askDeepSeek(history, userText) {
  if (!process.env.DEEPSEEK_API_KEY) {
    throw new Error("DEEPSEEK_API_KEY is missing");
  }

  const response = await fetch(DEEPSEEK_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.DEEPSEEK_API_KEY}`,
    },
    body: JSON.stringify({
      model: "deepseek-chat",
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        ...history,
        { role: "user", content: userText },
      ],
      temperature: 0.5,
      max_tokens: 400,
    }),
    signal: AbortSignal.timeout(18000),
  });

  if (!response.ok) {
    console.error("DeepSeek error:", response.status);
    throw new Error("DeepSeek request failed");
  }

  const data = await response.json();
  const answer = data.choices?.[0]?.message?.content?.trim();

  if (!answer) {
    throw new Error("DeepSeek returned an empty answer");
  }

  return answer.slice(0, 950);
}

function reply(res, text, history = [], endSession = false) {
  return res.status(200).json({
    version: "1.0",
    response: {
      text,
      end_session: endSession,
    },
    session_state: {
      history,
    },
  });
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Use POST" });
  }

  const body = req.body || {};
  const text = String(body.request?.original_utterance || "").trim();

  if (body.session?.new && !text) {
    return reply(
      res,
      "Здравствуйте! Задайте мне вопрос, и я постараюсь помочь."
    );
  }

  if (!text) {
    return reply(res, "Не расслышала вопрос. Пожалуйста, повторите.");
  }

  if (/^(хватит|выход|закончить|пока)$/i.test(text)) {
    return reply(res, "До свидания!", [], true);
  }

  const history = cleanHistory(body.state?.session?.history);
  const userText = text.slice(0, 1000);

  try {
    const answer = await askDeepSeek(history, userText);

    const updatedHistory = [
      ...history,
      { role: "user", content: userText },
      { role: "assistant", content: answer },
    ]
      .slice(-6)
      .map((item) => ({
        ...item,
        content: item.content.slice(0, 800),
      }));

    return reply(res, answer, updatedHistory);
  } catch (error) {
    console.error("Skill error:", error.message);

    return reply(
      res,
      "Извините, сейчас не удалось получить ответ. Попробуйте ещё раз.",
      history
    );
  }
}
