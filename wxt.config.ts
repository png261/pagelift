import { defineConfig } from 'wxt';

export default defineConfig({
  manifest: ({ mode }) => ({
    name: 'PageLift – Copy Page as Markdown',
    short_name: 'PageLift',
    description:
      'Turn the current page or selection into clean Markdown for ChatGPT, Claude, Obsidian and Notion. Runs locally.',
    permissions: ['activeTab', 'scripting', 'storage'],
    // Asked for at run time, and only when the user starts an "All tabs" batch clip.
    optional_host_permissions: ['<all_urls>'],
    // Development builds only: lets the end-to-end tests inject into the local fixture server.
    ...(mode === 'development' ? { host_permissions: ['http://localhost/*'] } : {}),
    action: { default_title: 'Copy this page as Markdown' },
    commands: {
      _execute_action: {
        suggested_key: { default: 'Alt+Shift+M', mac: 'Alt+Shift+M' },
      },
    },
  }),
});
