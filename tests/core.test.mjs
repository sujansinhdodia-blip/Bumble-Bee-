import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { BumbleBeeDatabase } from '../dist-electron/main/services/db.js';
import { DocumentService, assertSafeUserPath } from '../dist-electron/main/services/documentService.js';
import { UiaClient } from '../dist-electron/main/services/uiaClient.js';
import { ToolRegistry } from '../dist-electron/main/services/toolRegistry.js';
import { RealtimeHub } from '../dist-electron/main/services/wsHub.js';
import { AssistantService } from '../dist-electron/main/services/assistantService.js';
import { BrowserAgent } from '../dist-electron/main/services/browserAgent.js';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bumblebee-test-'));

test('SQLite database stores memories, reminders, notes, events, and permissions', () => {
  const db = new BumbleBeeDatabase(tmpDir);
  const mem = db.upsertMemory('favorite_editor', 'VS Code', 'preference', 'user');
  assert.equal(mem.key, 'favorite_editor');
  assert.equal(db.listMemories('editor')[0].value, 'VS Code');

  const rem = db.addReminder('Check build status', new Date(Date.now() + 60000).toISOString(), 'high');
  assert.equal(rem.completed, false);
  db.toggleReminder(rem.id, true);
  assert.equal(db.listReminders()[0].completed, true);

  const ev = db.addEvent({
    title: 'Design Review',
    startAt: '2026-12-15T10:00:00.000Z',
    endAt: '2026-12-15T11:00:00.000Z',
    location: 'Studio',
    description: 'HUD check',
  });
  assert.equal(db.listEvents().some((e) => e.id === ev.id), true);

  const note = db.saveNote('Architecture', 'Modular Electron + C# + Python', ['design']);
  assert.equal(db.listNotes()[0].title, 'Architecture');
  assert.ok(note.id);

  // Screen vision defaults to false (explicit opt-in)
  assert.equal(db.getPermissions().screen_vision, false);
  db.setPermission('screen_vision', true);
  assert.equal(db.getPermissions().screen_vision, true);
  db.close();
});

test('DocumentService creates valid Word .docx report and blocks system paths', async () => {
  const docs = new DocumentService();
  assert.throws(() => assertSafeUserPath('C:\\Windows\\System32\\evil.txt'), /Access denied/);

  const res = await docs.createWordReport({
    title: 'Engineering Laptop Comparison',
    subtitle: 'Automated Test Report',
    outDir: tmpDir,
    fileName: 'test_laptop_report.docx',
    sections: [
      {
        heading: 'Overview',
        paragraphs: ['Summary of engineering laptop options.'],
        bullets: ['Minimum 16GB RAM', 'Dedicated GPU or fast NPU'],
      },
    ],
    comparisonTable: {
      headers: ['Model', 'CPU', 'RAM'],
      rows: [
        ['Dell XPS 15', 'Core Ultra 7', '32GB'],
        ['ThinkPad P1', 'Core Ultra 9', '32GB'],
      ],
    },
  });

  assert.ok(fs.existsSync(res.filePath));
  assert.ok(res.bytes > 2000);
  const magic = fs.readFileSync(res.filePath).subarray(0, 2).toString('utf8');
  assert.equal(magic, 'PK'); // OOXML .docx is a valid ZIP archive
});

test('BumbleBee.UIA.exe daemon responds to ping, system_metrics, list_windows, and blocks shells', async () => {
  const exePath = path.resolve(process.cwd(), 'native', 'BumbleBee.UIA', 'bin', 'BumbleBee.UIA.exe');
  const uia = new UiaClient(exePath);
  try {
    const ping = await uia.call('ping');
    assert.equal(ping.status, 'ready');

    const metrics = await uia.call('system_metrics');
    assert.equal(typeof metrics.volumePercent, 'number');

    const wins = await uia.call('list_windows');
    assert.ok(Array.isArray(wins));

    await assert.rejects(() => uia.call('launch_app', { target: 'powershell.exe' }), /disabled by Bumble Bee security policy/);
    await assert.rejects(() => uia.call('launch_app', { target: 'cmd.exe' }), /disabled by Bumble Bee security policy/);
  } finally {
    uia.stop();
  }
});

test('ToolRegistry enforces permissions, confirmation gates, emergency stop, and blocks arbitrary shell', async () => {
  const dbDir = path.join(tmpDir, 'reg-test');
  const db = new BumbleBeeDatabase(dbDir);
  const hub = new RealtimeHub(db, 0);
  const uia = new UiaClient(path.resolve(process.cwd(), 'native', 'BumbleBee.UIA', 'bin', 'BumbleBee.UIA.exe'));
  const browser = new BrowserAgent();
  const docs = new DocumentService();
  const assistant = new AssistantService(db, hub);
  const registry = new ToolRegistry(db, hub, uia, browser, docs, assistant);

  const tools = registry.listMetadata();
  assert.equal(tools.some((t) => /shell|powershell|exec/i.test(t.name)), false);

  const ctx = {
    isEmergencyStopped: () => false,
    setVisionActive: () => {},
    setAutomationActive: () => {},
    requestConfirmation: async () => false, // Always deny for this test
  };

  // Screen vision disabled by default -> blocked
  await assert.rejects(() => registry.execute('capture_screen', { mode: 'full' }, ctx), /Permission 'screen_vision' is disabled/);

  // Sensitive delete_file -> blocked when user denies confirmation
  const tempFile = path.join(tmpDir, 'keep-me.txt');
  fs.writeFileSync(tempFile, 'important');
  await assert.rejects(() => registry.execute('delete_file', { path: tempFile }, ctx), /User declined confirmation/);
  assert.ok(fs.existsSync(tempFile));

  // Emergency stop halts execution
  await assert.rejects(
    () =>
      registry.execute('list_windows', {}, {
        ...ctx,
        isEmergencyStopped: () => true,
      }),
    /Emergency Stop/
  );

  uia.stop();
  db.close();
});

