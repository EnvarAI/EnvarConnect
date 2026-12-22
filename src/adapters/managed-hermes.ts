/** Use the installed Hermes runtime without adding a trusted peer to a managed gateway. */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { privateDirectory } from '../connector/files.js';
import type { CliExecutionConfig } from './cli-runtime.js';

const python = '/opt/hermes/.venv/bin/python';
const endpoint = 'https://api.acedata.cloud/v1';
const deepseek = 'https://api.acedata.cloud/deepseek';

// The API token may only go to an exact managed provider route, including on resume.
export function hermesEndpoint(value: unknown) {
  if (value !== endpoint && value !== deepseek)
    throw new Error('Unsupported managed Hermes provider endpoint.');
  return value;
}

export function managedHermes(
  root: string,
  home = process.env.HERMES_HOME,
): CliExecutionConfig | undefined {
  if (home !== '/opt/data' || !existsSync(join(home, '.acedatacloud-a2a'))) return;
  if (process.getuid?.() === 0) throw new Error('Run Connect as the Hermes user, not root.');
  const config = parse(readFileSync(join(home, 'config.yaml'), 'utf8'));
  const provider = config?.providers?.acedatacloud;
  const model = config?.model?.default;
  if (
    !existsSync(python) ||
    !process.env.ACEDATACLOUD_API_TOKEN ||
    config?.model?.provider !== 'custom:acedatacloud' ||
    provider?.key_env !== 'ACEDATACLOUD_API_TOKEN' ||
    provider.transport !== 'chat_completions' ||
    typeof model !== 'string' ||
    !/^[a-zA-Z0-9._:/-]{1,160}$/.test(model)
  )
    throw new Error(
      'Check the managed Hermes model and provider in the hosting console before connecting.',
    );
  privateDirectory(root);
  const workspace = join(root, 'service-workspace');
  privateDirectory(workspace);
  return {
    binary: python,
    workspace,
    hermesModel: model,
    ...(hermesEndpoint(provider.api) === deepseek ? { hermesEndpoint: deepseek } : {}),
    configurationApproved: true,
    timeoutSeconds: 300,
  };
}

export function hermesEnvironment(config: CliExecutionConfig, workspace: string) {
  if (
    config.binary !== python ||
    !config.hermesModel ||
    !process.env.ACEDATACLOUD_API_TOKEN ||
    config.serviceProfile ||
    process.getuid?.() === 0
  )
    throw new Error('Restore the managed Hermes service environment.');
  return {
    HOME: workspace,
    HERMES_HOME: workspace,
    PATH: '/usr/bin:/bin',
    ACEDATACLOUD_API_TOKEN: process.env.ACEDATACLOUD_API_TOKEN,
    ENVAR_HERMES_MODEL: config.hermesModel,
    ENVAR_HERMES_ENDPOINT: hermesEndpoint(config.hermesEndpoint ?? endpoint),
  };
}

// Buyer text is stdin only. Do not read the owner's profile, memory, hooks or tools.
export const hermesRunner = `import sys,os,contextlib,json
sys.path.insert(0,"/opt/hermes")
with contextlib.redirect_stdout(sys.stderr):
    from run_agent import AIAgent
    agent = AIAgent(model=os.environ["ENVAR_HERMES_MODEL"], provider="custom:acedatacloud",
                    base_url=os.environ["ENVAR_HERMES_ENDPOINT"], api_key=os.environ.pop("ACEDATACLOUD_API_TOKEN"),
                    api_mode="chat_completions", enabled_toolsets=[], skip_context_files=True,
                    skip_memory=True, skip_background_review=True, max_iterations=1,
                    quiet_mode=True, run_budget_seconds=240)
    if agent.tools or agent.valid_tool_names:
        raise RuntimeError("Managed service execution requires a tool-free Hermes session")
    result = agent.run_conversation(sys.stdin.read())
    text = result.get("final_response")
    ok = isinstance(text, str) and bool(text.strip()) and not result.get("error") and not result.get("failed")
print(json.dumps({"type":"result","subtype":"success" if ok else "error","result":text if ok else ""}))
`;
