# Prompt for implementing the `replace` command feature

## Intent
Create a new Bash terminal command called **`replace <file>`** (e.g., `replace index.js`). When executed, it should launch an interactive REPLACER interface that shows the current **Name**, **Type**, and **Line** (number of lines) of the target file, then open a multiline editor where users can paste the entire new content. The user finishes editing with **CTRL+H**. Afterwards a configuration prompt asks for a new **Name** (defaults to the original filename, editable or removed via backspace); pressing Enter confirms. The new content must overwrite the file entirely (not append). If the filename changes, save to the new name with proper file handling. Finally display the updated Name, Type, and Line. Integrate the function permanently into `~/.bashrc` via a heredoc, avoiding duplicates and preserving existing content.

## Behavior & Steps
1. **Validate argument** – if `<file>` is missing or empty, print usage and exit.
2. **Check existence** – if the file/directory does not exist, print `"Error: file '<target>' not found."` and exit.
3. **Gather metadata**:
   - `name=$(basename "$target")`
   - `type=$(if [[ -d "$target" ]]; then echo "directory"; elif [[ -L "$target" ]]; then echo "symlink"; else echo "regular"; fi)`
   - `line_count=$(wc -l < "$target")`
4. **Display REPLACER header**:
   ```
   Name: <name>
   Type: <type>
   Line: <line_count>
   Start replacing!
   ```
5. **Open multiline editor**:
   - Create a temporary file `tmpfile=$(mktemp)`.
   - Loop: write line number prefix (`printf "%d.> " "$lineno" >> "$tmpfile"`), then `read -r line`. Stop when `line` is empty *and* the user has sent Ctrl+H (detected by sending `\x08` character; in practice instruct user to press Ctrl+H to exit). Increment `lineno` each iteration.
6. **Configuration prompt**:
   - Print `Configuration (Name [default: $name]:)`.
   - `read -r new_name`. If empty, set `new_name="$name"`.
7. **Confirmation**:
   - `read -p "Confirm replacement? (Enter to continue) " confirm`. Abort if unanswered.
8. **Atomic write**:
   - Move `tmpfile` to destination:
     - If `new_name == name`: `mv "$tmpfile" "$name"`.
     - Else: `mv "$tmpfile" "$new_name"`.
   - If `mv` fails, delete `tmpfile`, print error `"Error: failed to save replacement.",` and return without touching original file.
9. **Update info**:
   - Recompute `line_count=$(wc -l < "$new_name")`.
   - Print updated header again.
10. **Success message**: `Replacement saved successfully.`

## Edge Cases & Error Handling
- **File not found** → abort, no changes.
- **Empty file** → allowed; result will have 0 lines.
- **Input ends without Ctrl+H** → treat as incomplete, abort.
- **Permission denied during write** → catch error, leave original file intact, inform user.
- **Relative vs absolute paths** → resolve with `$PWD` appropriately before operations; preserve user-provided path as-is for moving.
- **Backspace to remove name** → accept empty string as deletion.

## .bashrc Integration
Add the following **only if** `replace(` not already defined in `~/.bashrc`:
```bash
if ! grep -q '^replace()' ~/.bashrc; then
    cat <<'EOF' >> ~/.bashrc
replace() {
    local target="$1"
    if [[ -z "$target" ]]; then
        echo "Usage: replace <file>"
        return 1
    fi
    if [[ ! -e "$target" ]]; then
        echo "Error: file '$target' not found."
        return 1
    fi
    local name=$(basename "$target")
    local type=$(if [[ -d "$target" ]]; then echo "directory"; elif [[ -L "$target" ]]; then echo "symlink"; else echo "regular"; fi)
    local line_count=$(wc -l < "$target")
    echo "REPLACER"
    printf "%-30s %-15s %s\n" "Name:" "$name" "Type:" "$type" "Line:" "$line_count"
    echo "Start replacing!"
    local tmpfile=$(mktemp)
    local lineno=1
    while true; do
        printf "%d.> " "$lineno" >> "$tmpfile"
        read -r line
        if [[ -z "$line" && "$REPLY" == $'\x08' ]]; then break; fi
        echo "$line" >> "$tmpfile"
        ((lineno++))
    done
    echo "Configuration (Name [default: $name]):"
    read -r new_name
    if [[ -z "$new_name" ]]; then new_name="$name"; fi
    read -p "Confirm replacement? (Enter to continue) " confirm
    if [[ -z "$confirm" ]]; then
        if ! mv "$tmpfile" "$new_name"; then
            echo "Error: failed to save replacement."
            rm -f "$tmpfile"
            return 1
        fi
    else
        rm -f "$tmpfile"
        echo "Operation cancelled."
        return 1
    fi
    echo "REPLACER"
    printf "%-30s %-15s %s\n" "Name:" "$(basename "$new_name")" "Type:" "$type" "Line:" "$(wc -l < "$new_name")"
    echo "Replacement saved successfully."
}
EOF
fi
```
This appends without duplicating.

## Verification Checklist (for implementer)
- Run `replace index.js` (or any existing file).
- Observe REPLACER screen, edit lines, press **Ctrl+H** to finish.
- Confirm new content written, and that `index.js` (or new name) shows correct Name, Type, Line.
- Check `.bashrc` contains the function once.
- Test error paths: non‑existent file, empty input, permission issue.

## Design Notes
- Use only Bash built‑ins; avoid extra packages.
- Atomic write via `mktemp` + `mv`.
- Preserve original file until move succeeds.
- Do not alter other commands or features.

*AI will generate the implementation prompt suitable for another coding assistant.*
