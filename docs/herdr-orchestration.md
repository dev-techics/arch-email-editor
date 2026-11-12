# Herdr Multi-Agent Orchestration Guide

This guide documents how to orchestrate multi-agent workspaces, tabs, 2x2 grids, and worker pools using **Herdr** (`herdr-app` and `herdr-core` / `hc`).

---

## 1. Architecture: `herdr-app` vs `herdr-core` (`hc`)

Herdr terminal architecture consists of two primary layers:

1. **`herdr-app` (Window & View Layer)**:
   - Native GPU interface (GPUI) displaying spaces, tabs, layouts, and pane splits.
   - Controlled via `herdr-app do <command> '<json_args>'`.
   - Commands: `tab.new`, `tab.rename`, `tab.select`, `pane.split`, `pane.close`, `herdr-app ls`, `herdr-app status`, `herdr-app shot`.

2. **`herdr-core` / `hc` (Process & Terminal Runtime)**:
   - Keeps processes and terminal sessions alive independently of the window.
   - Every terminal is assigned an address (e.g., `t4`, `t5`).
   - Commands: `hc ls`, `hc get <t>`, `hc send <t> "<command>"`, `hc label <t> key=val`, `hc read <t>`, `hc wait <t>`.

> [!NOTE]
> Environment variables injected by `herdr-core` include:
> - `HC_TERMINAL_ID` (e.g. `t4`): Your calling terminal address.
> - `HC_TERMINAL_SOCKET`: Path to the core UNIX socket.
> - `HC_SCOPE`: Unique session scope.

---

## 2. Inspecting Layout and State

```bash
# List spaces, tabs, panes, and live terminals (JSON)
herdr-app ls

# Check window focus, active tab, active pane, and theme
herdr-app status

# List active terminals and agent statuses
hc ls

# Inspect a specific terminal's process, cwd, and labels
hc get <terminal_id>
```

---

## 3. Creating a Tab and 2x2 Grid

To create a clean 2x2 grid layout (4 panes) in Herdr:

### Step 1: Create the Tab
```bash
herdr-app do tab.new '{
  "name": "workers",
  "space": "<space_id>",
  "folder": "/path/to/project"
}'
```
*Returns: `{"space": "...", "tab": "tb...", "terminal": "t5"}`.*

### Step 2: Split Panes Geometrically
1. **Initial Pane ($P_1$)**: Created automatically by `tab.new`.
2. **Split $P_1$ Right $\rightarrow$ $P_2$ (Top-Right)**:
   ```bash
   herdr-app do pane.split '{"direction": "right", "pane": "<P1_ID>"}'
   ```
   *Returns $P_2$ (e.g., `pe5...`, terminal `t6`).*

3. **Split $P_1$ Down $\rightarrow$ $P_3$ (Bottom-Left)**:
   ```bash
   herdr-app do pane.split '{"direction": "down", "pane": "<P1_ID>"}'
   ```
   *Returns $P_3$ (e.g., `p49...`, terminal `t7`).*

4. **Split $P_2$ Down $\rightarrow$ $P_4$ (Bottom-Right)**:
   ```bash
   herdr-app do pane.split '{"direction": "down", "pane": "<P2_ID>"}'
   ```
   *Returns $P_4$ (e.g., `p04...`, terminal `t8`).*

### Grid Topology Result
```
┌───────────────────────────┬───────────────────────────┐
│ P1 (Top-Left, t5)         │ P2 (Top-Right, t6)        │
├───────────────────────────┼───────────────────────────┤
│ P3 (Bottom-Left, t7)      │ P4 (Bottom-Right, t8)     │
└───────────────────────────┴───────────────────────────┘
```

---

## 4. Renaming & Labeling

### Renaming a Tab
```bash
herdr-app do tab.rename '{"id": "<tab_id>", "name": "New Tab Name"}'
```

### Labeling Terminals in `hc`
Labels help identify agents in CLI inspection and Herdr sidebar:
```bash
hc label <t> name="Coding" role="coding"
```

### Selecting/Switching Tabs
```bash
herdr-app do tab.select '{"id": "<tab_id>"}'
```

---

## 5. Launching Coding Agents

### Antigravity (`agy`)
Run interactively with a designated model:
```bash
# Gemini 3.8 Flash (Low)
hc send <t> "agy --model gemini-3.8-flash-low"

# Gemini 3.8 Flash (Medium)
hc send <t> "agy --model gemini-3.8-flash-medium"

# With an initial role prompt:
hc send <t> "agy --model gemini-3.8-flash-low -i 'You are the Coding worker.'"
```

### OpenCode (`opencode`)
1. **Default Model Configuration** (`~/.config/opencode/opencode.json`):
   ```json
   {
     "$schema": "https://opencode.ai/config.json",
     "model": "opencode/deepseek-v4.1-flash-free"
   }
   ```
2. **Reload config**:
   ```bash
   opencode reload
   ```
3. **Launch in terminal**:
   ```bash
   hc send <t> "opencode"
   # Or with an initial prompt:
   hc send <t> "opencode --prompt 'You are the Bug Fix worker.'"
   ```

---

## 6. Herdr Agent Status Integration

To enable live status badges (`idle`, `working`, `blocked`, `done`) in the Herdr window:
```bash
herdr integration status
herdr integration install opencode
herdr integration install antigravity-cli
```
These install OSC 7501 lifecycle hooks so Herdr automatically tracks agent activity.
