import fs from 'node:fs';
import { chromium, Browser, BrowserContext, Page } from 'playwright-core';

export interface SearchResultItem {
  title: string;
  url: string;
  snippet: string;
}

function findWindowsBrowser(): { executablePath: string; channel?: 'chrome' | 'msedge' } {
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      return { executablePath: p };
    }
  }
  return { executablePath: '', channel: 'chrome' };
}

export class BrowserAgent {
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private page: Page | null = null;

  private async ensurePage(headless = false): Promise<Page> {
    if (this.page && !this.page.isClosed()) {
      return this.page;
    }

    const found = findWindowsBrowser();
    this.browser = await chromium.launch({
      headless,
      executablePath: found.executablePath || undefined,
      channel: found.executablePath ? undefined : found.channel,
      args: ['--start-maximized'],
    });
    this.context = await this.browser.newContext({ viewport: null });
    this.page = await this.context.newPage();
    return this.page;
  }

  public async openUrl(url: string, headless = false): Promise<{ url: string; title: string; textPreview: string }> {
    const normalized = /^https?:\/\//i.test(url) ? url : `https://${url}`;
    const page = await this.ensurePage(headless);
    await page.goto(normalized, { waitUntil: 'domcontentloaded', timeout: 25000 });
    await page.waitForTimeout(800);
    const title = await page.title();
    const text = await page.evaluate(() => (document.body?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 4000));
    return { url: page.url(), title, textPreview: text };
  }

  public async searchWeb(query: string, limit = 6, openVisible = true): Promise<SearchResultItem[]> {
    // Fast HTML search via DuckDuckGo HTML endpoint + Playwright fallback if visible browser requested
    if (openVisible) {
      try {
        const page = await this.ensurePage(false);
        const searchUrl = `https://duckduckgo.com/?q=${encodeURIComponent(query)}`;
        await page.goto(searchUrl, { waitUntil: 'domcontentloaded', timeout: 20000 });
        await page.waitForTimeout(1400);
        const items = await page.evaluate((maxItems: number) => {
          const links = Array.from(document.querySelectorAll('a[data-testid="result-title-a"], .result__a'));
          const out: Array<{ title: string; url: string; snippet: string }> = [];
          for (const a of links) {
            if (out.length >= maxItems) break;
            const el = a as HTMLAnchorElement;
            const title = (el.innerText || '').trim();
            const url = el.href;
            const container = el.closest('article, .result');
            const snippetEl = container?.querySelector('[data-result="snippet"], .result__snippet');
            const snippet = (snippetEl?.textContent || '').trim();
            if (title && url) out.push({ title, url, snippet });
          }
          return out;
        }, limit);
        if (items.length > 0) return items;
      } catch {
        // Fallback to direct HTTP DuckDuckGo HTML fetch below
      }
    }

    const res = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
      },
    });
    const html = await res.text();
    const results: SearchResultItem[] = [];
    const linkRegex = /<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
    const snippetRegex = /<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi;
    const snippets: string[] = [];
    let sm: RegExpExecArray | null;
    while ((sm = snippetRegex.exec(html)) !== null) {
      snippets.push(sm[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());
    }
    let m: RegExpExecArray | null;
    let idx = 0;
    while ((m = linkRegex.exec(html)) !== null && results.length < limit) {
      let url = m[1];
      const uddg = url.match(/uddg=([^&]+)/);
      if (uddg) url = decodeURIComponent(uddg[1]);
      const title = m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      if (title && url.startsWith('http')) {
        results.push({ title, url, snippet: snippets[idx] || '' });
      }
      idx++;
    }
    return results;
  }

  public async fetchReadablePage(url: string): Promise<{ url: string; title: string; content: string }> {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
      },
      signal: AbortSignal.timeout(12000),
    });
    const html = await res.text();
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : url;
    const cleaned = html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 6000);
    return { url, title, content: cleaned };
  }

  public async clickElement(selectorOrText: string): Promise<{ clicked: string }> {
    if (!this.page || this.page.isClosed()) throw new Error('No active browser page open.');
    try {
      await this.page.locator(selectorOrText).first().click({ timeout: 5000 });
      return { clicked: selectorOrText };
    } catch {
      await this.page.getByText(selectorOrText, { exact: false }).first().click({ timeout: 5000 });
      return { clicked: selectorOrText };
    }
  }

  public async fillInput(selector: string, value: string): Promise<{ filled: string }> {
    if (!this.page || this.page.isClosed()) throw new Error('No active browser page open.');
    await this.page.locator(selector).first().fill(value, { timeout: 5000 });
    return { filled: selector };
  }

  public async submitForm(selector?: string): Promise<{ submitted: boolean; url: string }> {
    if (!this.page || this.page.isClosed()) throw new Error('No active browser page open.');
    if (selector) {
      await this.page.locator(selector).first().click({ timeout: 5000 });
    } else {
      await this.page.keyboard.press('Enter');
    }
    await this.page.waitForTimeout(1000);
    return { submitted: true, url: this.page.url() };
  }

  public async getCurrentPageInfo(): Promise<{ url: string; title: string; textPreview: string }> {
    if (!this.page || this.page.isClosed()) {
      return { url: '', title: 'No browser page active', textPreview: '' };
    }
    return {
      url: this.page.url(),
      title: await this.page.title(),
      textPreview: await this.page.evaluate(() => (document.body?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 4000)),
    };
  }

  public async capturePageScreenshot(): Promise<{ base64Png: string; url: string; title: string }> {
    if (!this.page || this.page.isClosed()) throw new Error('No active browser page open.');
    const buf = await this.page.screenshot({ type: 'png' });
    return {
      base64Png: buf.toString('base64'),
      url: this.page.url(),
      title: await this.page.title(),
    };
  }

  public async close(): Promise<void> {
    try {
      await this.browser?.close();
    } catch {
      // ignore
    }
    this.browser = null;
    this.context = null;
    this.page = null;
  }
}

