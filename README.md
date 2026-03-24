# ChatGPT Bulk Exporter with Projects

A browser-console script that exports ChatGPT conversations — including project folders — into local files, one conversation per JSON file.

This exists because bulk export (especially including projects) was not reliably available through extensions or existing scripts in my environment (Chrome + Ubuntu). This is a practical, working solution, not a polished product.

## Requirements

- Chrome or Edge (tested on Chrome, Ubuntu)
- Logged into https://chatgpt.com
- Your conversations and projects visible in the left sidebar

## Execution

1. Open Chrome and navigate to:
   https://chatgpt.com

   Do not run this from a specific conversation URL — use the main app view where your sidebar is visible.

2. Confirm:
   - You are logged in
   - You can see your conversations
   - You can see your project folders in the left panel

3. Open Developer Tools:
   - Press `F12`
   - If needed, switch to the **Console** tab

4. Paste the contents of `exporter.js` into the console and press Enter

5. A green button labeled:
   **"Start ChatGPT Export"**
   will appear in the top-right of the page

6. Click the button

7. The browser will prompt you to choose a folder:
   - This is the root directory where all conversations will be written
   - You only need to approve this once

8. The export begins immediately:
   - Progress is printed in the console
   - You will see:
     - current conversation index (e.g. 42/231)
     - the exact file being written
     - project names as they are processed

9. Wait for completion:
   - A final message will confirm completion
   - A `manifest.json` file is written alongside the exported folders

## Output Structure

<selected-folder>/
├── root/
├── archived/
├── projects/
│   ├── <project name>/
│   └── ...
└── manifest.json

Each conversation is saved as a separate `.json` file using its title as the filename (cleaned for filesystem safety and deduplicated if needed).

## What This Does

- Enumerates all conversations:
  - root
  - archived
  - project-based
- Fetches full conversation payloads
- Writes each conversation as an individual JSON file
- Organizes output by location (root / archived / project)

## Security

This script does **not** send your data anywhere.

- It does not make requests to any external services
- It does not upload, transmit, or store your data outside your machine
- The only network calls it makes are to ChatGPT itself, using your already-authenticated browser session
- All exported data is written directly to a local folder you explicitly choose

## Limitations

- Relies on ChatGPT’s current internal web endpoints
- May break if OpenAI changes API structure or response formats
- Requires a browser that supports the File System Access API
- Not optimized for extremely large exports beyond browser limits

## Maintenance Reality

This is not an actively maintained product.

If it breaks:
- I may fix it if I notice and have time
- I may not

If you need it long-term, assume you may need to adjust it yourself or fork it.

## Format Choice

Output is raw JSON to preserve full fidelity of conversations.

## License

MIT
