import { chromium, devices } from 'playwright';
import http from 'http';
import fs from 'fs';
import path from 'path';

// Simple static server
const PORT = 8089;
const MIME_TYPES = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'application/javascript',
  '.json': 'application/json',
  '.png': 'image/png'
};

const server = http.createServer((req, res) => {
  let filePath = path.join(process.cwd(), req.url === '/' ? 'index.html' : req.url.split('?')[0]);
  const ext = path.extname(filePath);
  
  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404);
      res.end('Not Found');
    } else {
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'text/plain' });
      res.end(content);
    }
  });
});

server.listen(PORT, async () => {
  console.log(`Test server running at http://localhost:${PORT}`);

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    ...devices['iPhone 14'],
    locale: 'en-US'
  });

  const page = await context.newPage();

  // Track console logs & page errors
  page.on('console', msg => console.log('BROWSER LOG:', msg.type(), msg.text()));
  page.on('pageerror', err => console.error('PAGE ERROR:', err));
  page.on('requestfailed', req => console.warn('FAILED REQ:', req.url(), req.failure().errorText));

  // Navigate to mobile view URL
  await page.goto(`http://localhost:${PORT}/#/@52.5174,13.3951,13/2026-07-30/18:28`);

  // Wait for map tiles & elements
  await page.waitForTimeout(2000);

  // Take screenshot
  await page.screenshot({ path: 'mobile_screenshot.png', fullPage: false });
  console.log('Mobile screenshot saved to mobile_screenshot.png');

  await browser.close();
  server.close();
  process.exit(0);
});
