import { pathToFileURL } from 'node:url';


const identity = 'agent-vault-local-no-persist';

function exactFields(input, fields) {
  if (!input || typeof input !== 'object' || Array.isArray(input)
      || Object.keys(input).sort().join(',') !== [...fields].sort().join(',')) {
    throw new Error('Unexpected request fields.');
  }
}

function text(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 12_000) {
    throw new Error('Expected bounded, nonempty text.');
  }
  return value;
}

export function validateRequest(input) {
  if (input?.operation === 'evaluate-recall') {
    exactFields(input, ['operation', 'prompt', 'referenceAnswer', 'answer']);
    for (const field of ['prompt', 'referenceAnswer', 'answer']) text(input[field]);
  } else if (input?.operation === 'answer-question') {
    exactFields(input, ['operation', 'prompt']);
    text(input.prompt);
  } else if (input?.operation === 'question-search-embeddings') {
    exactFields(input, ['operation', 'prompts']);
    if (!Array.isArray(input.prompts) || input.prompts.length < 1 || input.prompts.length > 8) {
      throw new Error('Expected one to eight prompts.');
    }
    input.prompts.forEach(text);
  } else {
    throw new Error('Unsupported operation.');
  }
  return input;
}

export async function runTool(input) {
  validateRequest(input);
  for (const name of ['DATABASE_URL', 'DATABASE_URL_UNPOOLED', 'CLERK_SECRET_KEY', 'NEON_REALTIME_SECRET']) {
    if (process.env[name]) throw new Error('Database, login and signing credentials are not allowed.');
  }
  if (input.operation === 'evaluate-recall') {
    const { evaluateRecall } = await import('../app/lib/v2/model.ts');
    return evaluateRecall({ userId: identity, prompt: input.prompt,
      referenceAnswer: input.referenceAnswer, answer: input.answer });
  }
  if (input.operation === 'answer-question') {
    const { answerQuestion } = await import('../shared/question-quality-experiment.mts');
    return { answer: await answerQuestion(input.prompt) };
  }
  const { requestQuestionSearchEmbeddings } = await import('../shared/question-search.mts');
  const result = await requestQuestionSearchEmbeddings({ userId: identity, prompts: input.prompts });
  return { embeddings: result.embeddings, model: result.model };
}

async function main() {
  if (process.argv.length !== 2) throw new Error('Use a single JSON request on stdin.');
  let bytes = 0;
  const chunks = [];
  for await (const chunk of process.stdin) {
    bytes += chunk.length;
    if (bytes > 65536) throw new Error('Request exceeds the allowed size.');
    chunks.push(chunk);
  }
  const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  const result = await runTool(input);
  console.log(JSON.stringify({ ok: true, operation: input.operation, persisted: false, result }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => {
    console.log(JSON.stringify({ ok: false, reason: 'AgentBridge tool failed; diagnostic details withheld.' }));
    process.exitCode = 1;
  });
}
