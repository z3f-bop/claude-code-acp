/**
 * Zed Editor Context - SQLite-based editor state access
 * 
 * This module provides access to Zed's internal state by querying its SQLite database.
 * This is a workaround until proper ACP editor context capabilities are implemented.
 * 
 * Database location: ~/Library/Application Support/Zed/db/0-stable/db.sqlite
 * 
 * @author Zeph <zeph@bop.bot>
 * @see https://github.com/zed-industries/claude-code-acp/issues/253
 */

import * as path from "node:path";
import * as os from "node:os";
import * as fs from "node:fs";
import { execSync } from "node:child_process";

const ZED_DB_PATH = path.join(
  os.homedir(),
  "Library/Application Support/Zed/db/0-stable/db.sqlite"
);

export interface OpenFile {
  path: string;
  isActive: boolean;
  scrollTopRow: number;
  language: string | null;
  position: number;
}

export interface EditorSelection {
  start: number;
  end: number;
}

export interface ZedEditorContext {
  available: boolean;
  openFiles: OpenFile[];
  activeFile: OpenFile | null;
  workspacePaths: string[];
  error?: string;
}

/**
 * Query Zed's SQLite database for current editor state.
 * 
 * Note: This reads from Zed's persisted state, which may not reflect
 * real-time changes until Zed flushes to disk.
 */
export function getZedEditorContext(): ZedEditorContext {
  // Check if database exists
  if (!fs.existsSync(ZED_DB_PATH)) {
    return {
      available: false,
      openFiles: [],
      activeFile: null,
      workspacePaths: [],
      error: "Zed database not found. Is Zed installed?"
    };
  }

  try {
    // Query open files with their state
    const query = `
      SELECT 
        e.buffer_path as path,
        e.scroll_top_row,
        e.language,
        i.active as is_active,
        i.position,
        w.paths as workspace_paths
      FROM editors e
      JOIN items i ON e.item_id = i.item_id AND e.workspace_id = i.workspace_id
      JOIN workspaces w ON e.workspace_id = w.workspace_id
      WHERE e.buffer_path IS NOT NULL
      ORDER BY i.active DESC, i.position ASC;
    `;

    const result = execSync(
      `sqlite3 -json "${ZED_DB_PATH}" "${query.replace(/\n/g, ' ')}"`,
      { encoding: "utf-8", timeout: 5000 }
    );

    if (!result.trim()) {
      return {
        available: true,
        openFiles: [],
        activeFile: null,
        workspacePaths: [],
      };
    }

    const rows = JSON.parse(result);
    
    const openFiles: OpenFile[] = rows.map((row: any) => ({
      path: row.path,
      isActive: row.is_active === 1,
      scrollTopRow: row.scroll_top_row || 0,
      language: row.language || null,
      position: row.position || 0,
    }));

    const activeFile = openFiles.find(f => f.isActive) || null;
    
    // Extract workspace paths from first row (they're the same for all)
    let workspacePaths: string[] = [];
    if (rows.length > 0 && rows[0].workspace_paths) {
      try {
        workspacePaths = JSON.parse(rows[0].workspace_paths);
      } catch {
        // Paths might be stored differently
      }
    }

    return {
      available: true,
      openFiles,
      activeFile,
      workspacePaths,
    };
  } catch (error) {
    return {
      available: false,
      openFiles: [],
      activeFile: null,
      workspacePaths: [],
      error: `Failed to query Zed database: ${error instanceof Error ? error.message : String(error)}`
    };
  }
}

/**
 * Format editor context for display in tool output
 */
export function formatEditorContext(context: ZedEditorContext): string {
  if (!context.available) {
    return `Editor context unavailable: ${context.error || "Unknown error"}`;
  }

  if (context.openFiles.length === 0) {
    return "No files currently open in Zed.";
  }

  let output = "## Zed Editor Context\n\n";
  
  if (context.activeFile) {
    output += `**Active file:** \`${context.activeFile.path}\`\n`;
    output += `- Scroll position: line ${context.activeFile.scrollTopRow}\n`;
    if (context.activeFile.language) {
      output += `- Language: ${context.activeFile.language}\n`;
    }
    output += "\n";
  }

  output += `**Open files (${context.openFiles.length}):**\n`;
  for (const file of context.openFiles) {
    const activeMarker = file.isActive ? " ← active" : "";
    const fileName = path.basename(file.path);
    output += `- \`${fileName}\` (line ${file.scrollTopRow})${activeMarker}\n`;
  }

  return output;
}
