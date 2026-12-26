// Every source the bot watches. Posts use the source's own title, text and link.
//
// type "feed"            : RSS / Atom feed. New items are posted.
// type "github-releases" : GitHub Releases REST API (skips drafts & prereleases so alpha floods never hide stable releases).
// type "links"           : HTML page with article links (for sites without RSS).
// type "page"            : A single page (terms, policies). Posts when its text changes.
//
// category controls the label and colour of the Discord post.

export const CATEGORIES = {
  launch: { label: "AI Lab News", color: 0x7c3aed, emoji: "🚀" },
  agent: { label: "AI Agent Update", color: 0x2563eb, emoji: "🤖" },
  policy: { label: "Terms & Policy Change", color: 0xdc2626, emoji: "📜" },
  news: { label: "AI News", color: 0x059669, emoji: "📰" },
};

// Pre-release builds are skipped so the channel only gets real releases.
const NO_PRERELEASE = /(alpha|beta|preview|nightly|\brc\b|-rc\.?\d*|canary|insiders)/i;

export const SOURCES = [
  // ── AI labs: model launches and announcements ───────────────────────
  { id: "openai-news", name: "OpenAI", category: "launch", type: "feed",
    url: "https://openai.com/news/rss.xml" },
  { id: "anthropic-news", name: "Anthropic", category: "launch", type: "links",
    url: "https://www.anthropic.com/news", base: "https://www.anthropic.com",
    pattern: /^\/news\/[a-z0-9-]+$/,
    exclude: /^\/news\/(announcements|features|policy|product|societal-impacts|public-benefit-fund)$/ },
  { id: "deepmind-blog", name: "Google DeepMind", category: "launch", type: "feed",
    url: "https://deepmind.google/blog/rss.xml" },
  { id: "google-ai-blog", name: "Google AI", category: "launch", type: "feed",
    url: "https://blog.google/technology/ai/rss/" },
  { id: "mistral-news", name: "Mistral AI", category: "launch", type: "feed",
    url: "https://mistral.ai/news/rss" },
  { id: "huggingface-blog", name: "Hugging Face", category: "launch", type: "feed",
    url: "https://huggingface.co/blog/feed.xml" },

  // ── AI agents and coding tools: new releases ───────────────────────
  { id: "claude-code", name: "Claude Code", category: "agent", type: "github-releases",
    repo: "anthropics/claude-code", url: "https://github.com/anthropics/claude-code/releases",
    titlePrefix: "Claude Code ", skipTitle: NO_PRERELEASE },
  { id: "codex-cli", name: "OpenAI Codex", category: "agent", type: "github-releases",
    repo: "openai/codex", url: "https://github.com/openai/codex/releases",
    titlePrefix: "Codex ", skipTitle: NO_PRERELEASE },
  { id: "gemini-cli", name: "Gemini CLI", category: "agent", type: "github-releases",
    repo: "google-gemini/gemini-cli", url: "https://github.com/google-gemini/gemini-cli/releases",
    titlePrefix: "Gemini CLI ", skipTitle: NO_PRERELEASE },
  { id: "cursor", name: "Cursor", category: "agent", type: "feed",
    url: "https://cursor.com/changelog/rss.xml" },
  { id: "github-copilot", name: "GitHub Copilot", category: "agent", type: "feed",
    url: "https://github.blog/changelog/label/copilot/feed/" },

  // ── Terms and policy pages: posts when the text changes ────────────
  { id: "openai-terms", name: "OpenAI Terms of Use", category: "policy", type: "page",
    url: "https://openai.com/policies/terms-of-use/" },
  { id: "openai-usage", name: "OpenAI Usage Policies", category: "policy", type: "page",
    url: "https://openai.com/policies/usage-policies/" },
  { id: "openai-privacy", name: "OpenAI Privacy Policy", category: "policy", type: "page",
    url: "https://openai.com/policies/row-privacy-policy/" },
  { id: "anthropic-consumer-terms", name: "Anthropic Consumer Terms", category: "policy", type: "page",
    url: "https://www.anthropic.com/legal/consumer-terms" },
  { id: "anthropic-commercial-terms", name: "Anthropic Commercial Terms", category: "policy", type: "page",
    url: "https://www.anthropic.com/legal/commercial-terms" },
  { id: "anthropic-aup", name: "Anthropic Usage Policy", category: "policy", type: "page",
    url: "https://www.anthropic.com/legal/aup" },
  { id: "anthropic-privacy", name: "Anthropic Privacy Policy", category: "policy", type: "page",
    url: "https://www.anthropic.com/legal/privacy" },
  { id: "google-genai-policy", name: "Google Generative AI Prohibited Use Policy", category: "policy", type: "page",
    url: "https://policies.google.com/terms/generative-ai/use-policy" },

  // ── AI news ─────────────────────────────────────────────────────────
  { id: "verge-ai", name: "The Verge", category: "news", type: "feed",
    url: "https://www.theverge.com/rss/ai-artificial-intelligence/index.xml" },
  { id: "tldr-ai", name: "TLDR AI", category: "news", type: "feed",
    url: "https://tldr.tech/api/rss/ai" },
  { id: "bens-bites", name: "Ben's Bites", category: "news", type: "feed",
    url: "https://www.bensbites.com/feed" },
];
