# Export Form to Markdown (Chrome extension)

Choose which fields on a web form to export, and get their labels and values as a Markdown file.

## Install (developer mode)

1. Open `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick this folder.
4. Optional: pin the extension using the puzzle-piece icon in the toolbar.

## Use

1. Open any page with a form and fill it in.
2. Click the extension's toolbar button. The popup lists every field it found, with its label, type and current value.
3. Tick the fields you want, or tick **Select all**.
   - **Filter** narrows the list. With a filter active, *Select all* only affects the fields you can see.
   - **Show empty fields**, **Show hidden inputs** and **Reveal passwords** control what's listed. Passwords are masked in the export unless *Reveal passwords* is on.
   - **Rescan** reads the page again, for example after you change a value. Your ticks are kept.
4. Click **Open MD** to open a temporary Markdown file in a new tab. You can edit it there, then copy or download it. You can also click **Download .md** to save it straight away.

Only fields that are ticked (and currently listed) are exported.

## What it detects

- `input` (text, email, number, date, …), `select` (including multi-select), `textarea`, and `contenteditable` editors
- Fields inside open shadow DOM, and inside iframes the extension can access
- Radio groups become one entry holding the chosen option. Checkboxes export as Yes/No. File inputs export the file names.
- Labels come from, in order: `<label>`, `aria-labelledby`, `aria-label`, nearby text, `placeholder`, `title`, then `name`/`id`
- Fields are grouped by form, with `<fieldset><legend>` used as subheadings

## Example output

```markdown
# Test form

- **Source:** <file:///…/test-form.html>
- **Exported:** 12/25/2026, 9:30:00 PM
- **Fields:** 3

- **First name:** Ada
- **Plan:** Pro
- **Notes:**
  > Line one
  > Line two
```

## Files

| File | Purpose |
| --- | --- |
| `manifest.json` | Manifest V3 config. Permissions: `activeTab`, `scripting`, `storage` |
| `popup.html/css/js` | The field picker, plus the page scanner that gets injected into the tab |
| `preview.html/js` | The temporary Markdown tab |
| `test/test-form.html` | A sample form for trying the extension |

## Notes

- Chrome doesn't let extensions run on `chrome://` pages or the Chrome Web Store.
- No data leaves your browser. The temporary export is kept in `chrome.storage.session` and is cleared when Chrome closes.
- To test on `test/test-form.html` opened as a `file://` URL, turn on **Allow access to file URLs** in the extension's details.
