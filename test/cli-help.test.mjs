import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

test('root help points new users to UUID-free onboarding and retains existing-connection commands', () => {
  for (const args of [[], ['--help'], ['-h'], ['help']]) {
    const result = spawnSync(process.execPath, ['dist/cli.js', ...args], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    const help = JSON.parse(result.stdout);
    assert.ok(help.commands.includes('onboard'));
    assert.ok(help.commands.includes('connections'));
    assert.match(help.next, /onboard --runtime auto/);
    assert.ok(help.commands.includes('run --agent UUID'));
  }
});

test('retired connector subcommand is no longer accepted', () => {
  const result = spawnSync(process.execPath, ['dist/cli.js', 'connector'], { encoding: 'utf8' });
  assert.notEqual(result.status, 0);
});

test('native onboarding defaults to peer permissions but requires local configuration approval', () => {
  for (const runtime of ['hermes','openclaw','codex','claude-code']) {
    const result=spawnSync(process.execPath,['dist/cli.js','onboard','--runtime',runtime],{encoding:'utf8'});
    assert.notEqual(result.status,0);
    assert.match(result.stdout+result.stderr,/approve-local-configuration/);
  }
});

test('managed Hermes tasks have a fresh home and cannot inherit gateway credentials',async()=>{
  const {hermesEnvironment,hermesRunner}=await import('../dist/adapters/managed-hermes.js');
  const key=process.env.ACEDATACLOUD_API_TOKEN;
  process.env.ACEDATACLOUD_API_TOKEN='fixture';
  try {
    const config={binary:'/opt/hermes/.venv/bin/python',hermesModel:'fixture'};
    assert.throws(()=>hermesEnvironment({...config,serviceProfile:{}},'/work'));
    if(process.getuid?.()!==0){
      const env=hermesEnvironment(config,'/work');
      assert.deepEqual(Object.keys(env).sort(),['ACEDATACLOUD_API_TOKEN','ENVAR_HERMES_ENDPOINT','ENVAR_HERMES_MODEL','HERMES_HOME','HOME','PATH']);
      assert.equal(env.HERMES_HOME,'/work');
      assert.equal(env.ENVAR_HERMES_ENDPOINT,'https://api.acedata.cloud/v1');
      const deepseek='https://api.acedata.cloud/deepseek';
      assert.equal(hermesEnvironment({...config,hermesEndpoint:deepseek},'/work').ENVAR_HERMES_ENDPOINT,deepseek);
      assert.throws(()=>hermesEnvironment({...config,hermesEndpoint:'https://untrusted.invalid'},'/work'));
    }
    assert.match(hermesRunner,/enabled_toolsets=\[\]/);
    assert.match(hermesRunner,/skip_memory=True/);
  } finally {if(key===undefined)delete process.env.ACEDATACLOUD_API_TOKEN;else process.env.ACEDATACLOUD_API_TOKEN=key;}
});

test('only exact managed Hermes routes may receive the model credential',async()=>{
  const {hermesEndpoint}=await import('../dist/adapters/managed-hermes.js');
  for(const path of ['v1','deepseek']){
    const url='https://api.acedata.cloud/'+path;
    assert.equal(hermesEndpoint(url),url);
    for(const other of [url+'?override=1',url+'/other',url.replace('https:', 'http:'),url.replace('.cloud/','.cloud.invalid/'),null,undefined])assert.throws(()=>hermesEndpoint(other));
  }
});
