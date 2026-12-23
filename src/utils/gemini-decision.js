/**
 * Minimal client for the Gemini Decisions API
 *
 * @see https://aistudio.google.com/docs/decisions-api
 */
const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/decisions'
const MODEL = 'gemini-decision-1'

/**
 * Let Gemini pick one of several options
 *
 * @param {object} request the question to decide
 * @param {string} request.question the question to answer
 * @param {string[]} request.options the possible answers, 2 to 255
 * @param {object[]} request.input content blocks which all questions are based on
 * @returns {Promise<{index: number, confidence: number, probabilities: number[]}>} the chosen option
 */
export async function chooseOption({question, options, input}) {
  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not set. See "Quizzes" in the README for how to get and set it.')
  }

  // the API sorts the keys, so pad them to keep the order of the page
  const keys = options.map((_, index) => `option_${String(index + 1).padStart(3, '0')}`)
  const response = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {'Content-Type': 'application/json', 'x-goog-api-key': apiKey},
    body: JSON.stringify({
      model: MODEL,
      input,
      questions: {
        quiz: {
          type: 'choice',
          instructions: question,
          criteria: Object.fromEntries(keys.map((key, index) => [key, options[index]])),
        },
      },
    }),
    signal: AbortSignal.timeout(120_000),
  })

  const body = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw new Error(`Gemini request failed (${response.status}): ${body.error?.message ?? response.statusText}`)
  }

  const answer = body.answers?.quiz
  const index = keys.indexOf(answer?.choice)
  if (index === -1) {
    throw new Error('Unexpected Gemini response: ' + JSON.stringify(body))
  }

  return {index, confidence: answer.confidence, probabilities: keys.map(key => answer.probabilities?.[key])}
}
