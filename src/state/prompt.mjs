
const VERSIONS = ['v7'];
let version = 'v7';

export function setPromptVersion(v) {
  if (!VERSIONS.includes(v)) throw new Error(`unknown --prompt ${v}; only ${VERSIONS.join(', ')} (earlier versions are in git history, a9fca37)`);
  version = v;
}

export const promptVersion = () => version;
