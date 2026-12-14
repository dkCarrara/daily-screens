/* Start Daily Screens automatically when you log in, so the morning check can run.
   Mac:     node scripts/autostart.mjs on | off | status      (a login item via launchd)
   Windows: node scripts/autostart.mjs on | off | status      (a Task Scheduler task; not yet tested on a real Windows machine) */
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync, existsSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const dir = resolve(fileURLToPath(new URL('..', import.meta.url))),
  node = process.execPath,
  label = 'com.dailyscreens.app';
const cmd = process.argv[2] || 'status';
if (process.platform === 'darwin') {
  const plist = join(homedir(), 'Library/LaunchAgents', `${label}.plist`),
    log = join(dir, 'data', 'server.log');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>\n<key>Label</key><string>${label}</string>\n<key>ProgramArguments</key><array><string>${node}</string><string>${join(dir, 'server.mjs')}</string></array>\n<key>WorkingDirectory</key><string>${dir}</string>\n<key>EnvironmentVariables</key><dict><key>PATH</key><string>${process.env.PATH || '/usr/local/bin:/usr/bin:/bin'}</string><key>HOME</key><string>${homedir()}</string></dict>\n<key>RunAtLoad</key><true/><key>KeepAlive</key><true/>\n<key>StandardOutPath</key><string>${log}</string><key>StandardErrorPath</key><string>${log}</string>\n</dict></plist>\n`;
  const uid = String(process.getuid());
  if (cmd === 'on') {
    mkdirSync(join(homedir(), 'Library/LaunchAgents'), { recursive: true });
    mkdirSync(join(dir, 'data'), { recursive: true });
    writeFileSync(plist, xml);
    try {
      execFileSync('launchctl', ['bootout', `gui/${uid}/${label}`], { stdio: 'ignore' });
    } catch {}
    execFileSync('launchctl', ['bootstrap', `gui/${uid}`, plist]);
    console.log(
      'On. Daily Screens now starts when you log in and restarts if it stops. Logs: data/server.log',
    );
  } else if (cmd === 'off') {
    try {
      execFileSync('launchctl', ['bootout', `gui/${uid}/${label}`], { stdio: 'ignore' });
    } catch {}
    if (existsSync(plist)) unlinkSync(plist);
    console.log('Off. It will no longer start by itself.');
  } else {
    let on = false;
    try {
      execFileSync('launchctl', ['print', `gui/${uid}/${label}`], { stdio: 'ignore' });
      on = true;
    } catch {}
    console.log(on ? 'On' : 'Off');
  }
} else if (process.platform === 'win32') {
  const name = 'Daily Screens',
    run = `cmd /c cd /d "${dir}" && "${node}" server.mjs`;
  if (cmd === 'on') {
    execFileSync('schtasks', [
      '/Create',
      '/F',
      '/TN',
      name,
      '/TR',
      run,
      '/SC',
      'ONLOGON',
      '/RL',
      'LIMITED',
    ]);
    console.log('On. Daily Screens now starts when you log in.');
  } else if (cmd === 'off') {
    try {
      execFileSync('schtasks', ['/Delete', '/F', '/TN', name]);
    } catch {}
    console.log('Off.');
  } else {
    try {
      execFileSync('schtasks', ['/Query', '/TN', name], { stdio: 'ignore' });
      console.log('On');
    } catch {
      console.log('Off');
    }
  }
} else {
  console.log(
    'Auto-start is set up for Mac and Windows. On Linux, add `node server.mjs` to your login items or a systemd user service.',
  );
}
