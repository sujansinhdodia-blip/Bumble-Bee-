import { BrowserWindow } from 'electron';
import crypto from 'node:crypto';
import { WebSocket, WebSocketServer } from 'ws';
import type { ActivityLogEntry, WsEvent } from '../../shared/types';
import type { BumbleBeeDatabase } from './db';

export class RealtimeHub {
  private wss: WebSocketServer | null = null;
  private clients = new Set<WebSocket>();
  private mainWindow: BrowserWindow | null = null;
  public readonly port: number;

  constructor(private db: BumbleBeeDatabase, port = 47820) {
    this.port = port;
  }

  public attachWindow(win: BrowserWindow): void {
    this.mainWindow = win;
  }

  public start(): Promise<void> {
    return new Promise((resolve) => {
      this.wss = new WebSocketServer({ host: '127.0.0.1', port: this.port });
      this.wss.on('connection', (ws) => {
        this.clients.add(ws);
        ws.on('close', () => this.clients.delete(ws));
      });
      this.wss.on('listening', () => resolve());
      this.wss.on('error', () => resolve());
    });
  }

  public emit(event: WsEvent): void {
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.webContents.send('bumblebee:event', event);
    }
    const payload = JSON.stringify(event);
    for (const ws of this.clients) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(payload);
      }
    }
  }

  public log(
    category: ActivityLogEntry['category'],
    level: ActivityLogEntry['level'],
    title: string,
    detail: string
  ): ActivityLogEntry {
    const entry: ActivityLogEntry = {
      id: crypto.randomUUID(),
      category,
      level,
      title,
      detail,
      timestamp: new Date().toISOString(),
    };
    this.db.addActivityLog(entry);
    this.emit({ type: 'activity:log', payload: entry });
    return entry;
  }

  public stop(): void {
    for (const c of this.clients) {
      try {
        c.close();
      } catch {
        // ignore
      }
    }
    this.clients.clear();
    this.wss?.close();
    this.wss = null;
  }
}

