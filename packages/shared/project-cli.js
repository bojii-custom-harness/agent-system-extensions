import { randomBytes, createHash } from "node:crypto";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const failure = (message) => Object.assign(new Error(message), { statusCode: 503, code: "EXTENSION_PROJECT_CLI_FAILED" });
const installations = new Map();
export const browserURLLauncher = `process.stdout.write("\\nAGENT_SYSTEM_OAUTH_URL="+Buffer.from(process.argv[2],"utf8").toString("base64")+"\\n");`;

export function authorizationURL(output, authority) {
  // A complete framed line avoids parsing partial stdout chunks or CLI prose.
  for (const match of output.matchAll(/(?:^|\n)AGENT_SYSTEM_OAUTH_URL=([A-Za-z0-9+/=]+)\r?\n/g)) {
    const url = new URL(Buffer.from(match[1], "base64").toString("utf8"));
    if (url.protocol !== "https:" || url.hostname !== authority || !url.searchParams.get("state")) continue;
    const redirect = new URL(url.searchParams.get("redirect_uri"));
    if (redirect.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(redirect.hostname) || !redirect.port) throw failure("不支援的 OAuth callback。");
    return url.toString();
  }
  return undefined;
}

// Runs entirely inside the captured Project container. The supervisor survives an HTTP disconnect,
// bounds output/lifetime, and kills the complete child process group on cancellation/timeout.
const worker = `
const fs=require('fs'),{spawn}=require('child_process');
const [dir,input]=process.argv.slice(2), spec=JSON.parse(input);
let output='',stdout='',done=false;
const child=spawn(spec.argv[0],spec.argv.slice(1),{env:{...process.env,...spec.env},detached:true,stdio:['ignore','pipe','pipe']});
fs.writeFileSync(dir+'/pid',String(process.pid),{mode:384});
function stop(){try{process.kill(-child.pid,'SIGKILL')}catch{}}
const timer=setTimeout(stop,spec.timeout);
const cancellation=setInterval(()=>{if(fs.existsSync(dir+'/cancelled'))stop()},100);
process.on('SIGTERM',stop);
function collect(b){output+=b.toString();if(Buffer.byteLength(output)>262144){output=output.slice(0,131072);stop()}fs.writeFileSync(dir+'/output',output,{mode:384})}
child.stdout.on('data',b=>{stdout+=b.toString();collect(b)});child.stderr.on('data',collect);
function finish(code){if(done)return;done=true;clearTimeout(timer);clearInterval(cancellation);fs.writeFileSync(dir+'/result.tmp',JSON.stringify({exitCode:code,output:stdout,logs:output}),{mode:384});fs.renameSync(dir+'/result.tmp',dir+'/result');}
child.on('error',()=>finish(127));child.on('close',code=>finish(code??124));
`;

export async function projectCLI(host, extension, environment = {}) {
  if (!host.projectRuntime || !host.readPackageFile) throw failure("請升級宿主以支援遠端 Project CLI。");
  const runtime = await host.projectRuntime();
  const root = `/state/extension-runtime/${extension}`;
  const jobs = `/tmp/extension-cli-${createHash("sha256").update(extension + runtime.identity).digest("hex").slice(0,24)}`;
  async function node(script, args = []) {
    const result = await runtime.execute(["node", "-e", script, ...args]);
    if (result.exitCode !== 0) throw failure("遠端 Project CLI 操作失敗。");
    return result.stdout;
  }
  async function start(argv, env = {}, timeout = 45000, id = randomBytes(16).toString("hex")) {
    if (!/^[a-z0-9-]{1,80}$/.test(id)) throw failure("Invalid CLI operation identity");
    const dir = `${jobs}/${id}`;
    await node(`
      const fs=require('fs'),{spawn}=require('child_process'),[dir,worker,spec]=process.argv.slice(1);
      fs.mkdirSync(dir,{recursive:true,mode:448});
      if(fs.existsSync(dir+'/worker.cjs'))throw Error('operation already exists');
      fs.writeFileSync(dir+'/worker.cjs',worker,{mode:384});
      const child=spawn(process.execPath,[dir+'/worker.cjs',dir,spec],{detached:true,stdio:'ignore'});child.unref();
    `, [dir, worker, JSON.stringify({ argv, env: { ...environment, ...env }, timeout })]);
    return id;
  }
  async function inspect(id) {
    if (!/^[a-z0-9-]{1,80}$/.test(id)) throw failure("Invalid CLI operation identity");
    return JSON.parse(await node(`
      const fs=require('fs'),dir=process.argv[1];
      if(!fs.existsSync(dir)){console.log('null');process.exit()}
      const result=fs.existsSync(dir+'/result')?JSON.parse(fs.readFileSync(dir+'/result','utf8')):{exitCode:null,output:fs.existsSync(dir+'/output')?fs.readFileSync(dir+'/output','utf8'):''};
      if(result.exitCode===null){
        if(fs.existsSync(dir+'/pid')){
          try{const pid=Number(fs.readFileSync(dir+'/pid','utf8'));if(!fs.readFileSync('/proc/'+pid+'/cmdline','utf8').includes(dir+'/worker.cjs'))result.exitCode=124}catch{result.exitCode=124}
        }else if(Date.now()-fs.statSync(dir).mtimeMs>5000)result.exitCode=124;
      }
      console.log(JSON.stringify(result));
    `, [`${jobs}/${id}`]));
  }
  async function cancel(id) {
    if (!/^[a-z0-9-]{1,80}$/.test(id)) throw failure("Invalid CLI operation identity");
    await node(`const fs=require('fs'),dir=process.argv[1];if(fs.existsSync(dir)){fs.writeFileSync(dir+'/cancelled','',{mode:384});try{const pid=Number(fs.readFileSync(dir+'/pid','utf8'));if(fs.readFileSync('/proc/'+pid+'/cmdline','utf8').includes(dir+'/worker.cjs'))process.kill(pid,'SIGTERM')}catch{}}`, [`${jobs}/${id}`]);
    for (let attempt = 0; attempt < 20; attempt++) {
      const state = await inspect(id);
      if (!state || state.exitCode !== null) { await remove(id); return; }
      await sleep(100);
    }
    throw failure("無法確認原 CLI 程序已停止，請重試。");
  }
  async function remove(id) {
    await node(`require('fs').rmSync(process.argv[1],{recursive:true,force:true})`, [`${jobs}/${id}`]);
  }
  async function run(argv, { env, timeout = 45000, allowFailure = false } = {}) {
    const id = await start(argv, env, timeout);
    try {
      const deadline = Date.now() + timeout + 10000;
      while (Date.now() < deadline) {
        const result = await inspect(id);
        if (result?.exitCode !== null && result) {
          if (result.exitCode !== 0 && !allowFailure) throw failure("CLI 操作失敗，請確認遠端 Project 的登入與設定。");
          return result;
        }
        await sleep(250);
      }
      await cancel(id);
      throw failure("遠端 Project CLI 操作逾時。");
    } finally { await remove(id); }
  }
  return {
    identity: runtime.identity, root, node, start, inspect, cancel, remove, run,
    async prepareBrowser() {
      await node(`const fs=require('fs'),[root,source]=process.argv.slice(1);fs.mkdirSync(root,{recursive:true,mode:448});fs.writeFileSync(root+'/browser-url.cjs',source,{mode:384})`, [root, browserURLLauncher]);
      return `node ${root}/browser-url.cjs %s`;
    },
    async readLogin() {
      return JSON.parse(await node(`const fs=require('fs');console.log(fs.existsSync(process.argv[1])?fs.readFileSync(process.argv[1],'utf8'):'null')`, [`${root}/login.json`]));
    },
    async saveLogin(login) {
      await node(`const fs=require('fs'),[root,data]=process.argv.slice(1);fs.mkdirSync(root,{recursive:true,mode:448});fs.writeFileSync(root+'/login.json',data,{mode:384})`, [root, JSON.stringify(login)]);
    },
    async install(files, script, probe) {
      const key = `${runtime.identity}:${extension}:${host.packageSha256}`;
      if (installations.has(key)) return installations.get(key);
      const operation = (async () => {
      const marker = await node(`const fs=require('fs');console.log(fs.existsSync(process.argv[1])?fs.readFileSync(process.argv[1],'utf8'):'')`, [`${root}/installed`]);
      if (marker.trim() === host.packageSha256 && (await run(probe, { allowFailure: true })).exitCode === 0) return;
      const contents = await Promise.all(files.map(async (name) => [name, await host.readPackageFile(`runtime/${name}`)]));
      const changed = await node(`
        const fs=require('fs'),[root,files]=process.argv.slice(1);
        fs.mkdirSync(root,{recursive:true,mode:448});
        let changed=false;
        for(const [name,data] of JSON.parse(files)){
          const bytes=Buffer.from(data,'base64'),path=root+'/'+name;
          if(!fs.existsSync(path)||!fs.readFileSync(path).equals(bytes))changed=true;
          fs.writeFileSync(path,bytes,{mode:448});
        }
        console.log(changed?'changed':'same');
      `, [root, JSON.stringify(contents)]);
      if (changed.trim() !== "same" || (await run(probe, { allowFailure: true })).exitCode !== 0) {
        await run(["flock", "-w", "600", "/tmp/extension-cli-install.lock", "sh", `${root}/${script}`], { timeout: 600000 });
      }
      if ((await run(probe, { allowFailure: true })).exitCode !== 0) throw failure("遠端 Project CLI 安裝驗證失敗。");
      const quote = (value) => "'" + value.replaceAll("'", "'\\''") + "'";
      const restore = `#!/bin/sh\nset -eu\n${probe.map(quote).join(" ")} || sh ${quote(`${root}/${script}`)}\n`;
      await node(`const fs=require('fs'),[root,hash,restore]=process.argv.slice(1);fs.writeFileSync(root+'/restore.sh',restore,{mode:448});fs.writeFileSync(root+'/installed',hash,{mode:384})`, [root, host.packageSha256, restore]);
      })();
      installations.set(key, operation);
      try { return await operation; } finally { installations.delete(key); }
    },
    async callback({ query, method = "GET", form, callbackPort, callbackPath }) {
      const url = new URL(`http://127.0.0.1:${callbackPort}${callbackPath}`);
      url.search = query;
      await node(`
        const [url,method,form]=process.argv.slice(1);
        fetch(url,{method,...(method==='POST'?{headers:{'content-type':'application/x-www-form-urlencoded'},body:form}:{}),redirect:'manual',signal:AbortSignal.timeout(15000)})
        .then(r=>{if(r.status>=400)process.exitCode=1}).catch(()=>{process.exitCode=1});
      `, [url.toString(), method, form || ""]);
      return { status: 200, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }, body: "授權已回傳原 Project runtime，正在確認登入。" };
    },
  };
}

/** Browser control stays on backend; only the CLI and loopback callback run remotely. */
export function browserLogin(browser, extension) {
  const pending = new Map();
  const locks = new Map();
  return {
    async current(host, cli) {
      const login = pending.get(host.project) || await cli.readLogin();
      if (!login) return undefined;
      if (login.identity !== cli.identity) {
        pending.delete(host.project);
        await cli.saveLogin(null);
        await host.cancelBrowserOAuthSession(login.token);
        throw failure("原登入 Project runtime 已更換，請重新登入。");
      }
      const state = await cli.inspect(login.id);
      if (login.expiresAt <= Date.now() || !state || state.exitCode !== null) {
        await this.cancel(host, cli, false);
        return undefined;
      }
      pending.set(host.project, login);
      await host.registerBrowserOAuthSession(login.token, login.expiresAt, (input) => cli.callback(input));
      return { authenticated: false, login: "pending", project: host.project, browserUrl: `/browser-remote/session/${login.token}`, expiresAt: login.expiresAt };
    },
    async cancel(host, cli, wait = true) {
      if (wait) await locks.get(host.project)?.catch(() => {});
      const login = pending.get(host.project) || await cli.readLogin();
      if (!login) return;
      if (login.identity === cli.identity) { await cli.cancel(login.id); }
      pending.delete(host.project);
      await cli.saveLogin(null);
      await host.cancelBrowserOAuthSession(login.token);
      await browser("DELETE", `/sessions/${login.token}`).catch(() => {});
    },
    async start(host, cli, argv, authority, env = {}) {
      const key = host.project;
      if (locks.has(key)) return locks.get(key);
      const operation = (async () => {
        const current = await this.current(host, cli);
        if (current) return current;
        const token = randomBytes(32).toString("base64url"), expiresAt = Date.now() + 300000;
        await browser("POST", "/sessions", { token, expiresAt });
        let id;
        try {
          const browserCommand = await cli.prepareBrowser();
          id = await cli.start(argv, { ...env, DISPLAY: ":0", BROWSER: browserCommand }, 300000);
          pending.set(key, { id, token, expiresAt, identity: cli.identity });
          await cli.saveLogin({ id, token, expiresAt, identity: cli.identity });
          await host.registerBrowserOAuthSession(token, expiresAt, (input) => cli.callback(input));
          const deadline = Date.now() + 30000;
          while (Date.now() < deadline) {
            const state = await cli.inspect(id);
            const url = authorizationURL(state?.logs || state?.output || "", authority);
            if (url) {
              const tab = await browser("POST", `/sessions/${token}/api/tabs`, { url });
              if (!tab?.id) throw failure("無法開啟登入頁。");
              await browser("POST", `/sessions/${token}/api/tabs/${encodeURIComponent(tab.id)}/activate`);
              return { authenticated: false, login: "pending", project: key, browserUrl: `/browser-remote/session/${token}`, expiresAt };
            }
            if (state?.exitCode !== null) throw failure(`${extension} 登入程序未產生授權網址。`);
            await sleep(250);
          }
          throw failure("等待登入網址逾時。");
        } catch (error) {
          if (id) await cli.cancel(id).catch(() => {});
          pending.delete(key);
          await cli.saveLogin(null).catch(() => {});
          await host.cancelBrowserOAuthSession(token).catch(() => {});
          await browser("DELETE", `/sessions/${token}`).catch(() => {});
          throw error;
        }
      })();
      locks.set(key, operation);
      try { return await operation; } finally { locks.delete(key); }
    },
  };
}
