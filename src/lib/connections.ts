/**
 * Connection status for the settings page. Keys stay in the server
 * environment; the page only learns whether each one is set. The variables are
 * used from phase 2 (Claude), phase 3 (email) and phase 4 (Lexware) on.
 */
export function connectionStatus() {
  return {
    lexware: Boolean(process.env.LEXWARE_API_KEY),
    claude: Boolean(process.env.ANTHROPIC_API_KEY),
    email: Boolean(process.env.SMTP_HOST),
  };
}
