# norescan — Universal Agent Integration Matrix

**Organization:** LostGit Solutions  
**Version:** 1.0.0-draft  

---

## 1. Agent Support Matrix

| Agent / Environment | Transport | Discovery Location | Rules Location | Skills Location | Installation Support |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Google Antigravity** | `stdio` MCP | `.gemini/antigravity/mcp/norescan.json` or project MCP | `AGENTS.md` | `.agents/skills/coderecall-memory/` | Full Automated (`coderecall agent install antigravity`) |
| **Cursor** | `stdio` MCP | `.cursor/mcp.json` | `.cursor/rules/norescan.mdc` or `.cursorrules` | `.cursor/skills/coderecall-memory/` | Full Automated (`coderecall agent install cursor`) |
| **Claude Code** | `stdio` MCP | `claude mcp add` / `.claude/config.json` | `CLAUDE.md` | `.claude/skills/coderecall-memory/` | Full Automated (`coderecall agent install claude-code`) |
| **OpenAI Codex / Copilot** | CLI stdio | Direct CLI invocation | `AGENTS.md` | N/A (CLI commands) | Instruction Scaffolding (`coderecall agent install codex`) |
| **VS Code (Generic)** | `stdio` MCP | `.vscode/mcp.json` (where supported) | `.github/copilot-instructions.md` | N/A | Full Automated (`coderecall agent install vscode`) |

---

## 2. Capabilities by Integration Type

| Capability | Stdio MCP | Agent Skill | Direct CLI Fallback |
| :--- | :---: | :---: | :---: |
| **Context on Demand** | Yes (`get_task_context`) | Yes (`coderecall context`) | Yes (`coderecall context`) |
| **Structural File Analysis**| Yes (`get_file_analysis`) | Yes (`coderecall explain`) | Yes (`coderecall explain`) |
| **Dependency Traversal** | Yes (`get_dependencies`) | Yes (`coderecall diff`) | Yes (`coderecall diff`) |
| **Session Recording** | Yes (`record_session`) | Yes (protocol directive) | Yes (`coderecall history add`) |
| **ADR Recording** | Yes (`record_decision`) | Yes (protocol directive) | Yes (`coderecall decisions add`)|
| **Real-time File Diff** | Yes (`get_changed_files`)| Yes (`coderecall diff`) | Yes (`coderecall diff`) |

