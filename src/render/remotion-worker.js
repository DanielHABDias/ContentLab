import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundle } from '@remotion/bundler';
import { renderFrames, renderMedia, renderStill, selectComposition } from '@remotion/renderer';

const request = JSON.parse(await readFile(process.argv[2], 'utf8'));
const entry = path.join(request.workDirectory, 'entry.tsx');
const imported = request.exportName === 'default' ? 'default as UserComponent' : `${request.exportName} as UserComponent`;
await writeFile(entry, `import React from 'react';\nimport {AbsoluteFill, Composition, registerRoot, staticFile} from 'remotion';\nimport {${imported}} from ${JSON.stringify(request.sourcePath)};\nconst resolve=(value)=>typeof value==='string'?(value.startsWith('public:')?staticFile(value.slice(7)):value):Array.isArray(value)?value.map(resolve):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).map(([k,v])=>[k,resolve(v)])):value;\nconst Scene=(raw)=>{const props=resolve(raw);return <AbsoluteFill style={{backgroundColor:'transparent',justifyContent:'center',alignItems:'center',overflow:'hidden'}}><UserComponent {...props}/></AbsoluteFill>;};\nconst Root=()=> <Composition id="ContentLabComponent" component={Scene} durationInFrames={${request.durationInFrames}} fps={${request.fps}} width={${request.width}} height={${request.height}} defaultProps={${JSON.stringify(request.props)}}/>;\nregisterRoot(Root);\n`);
// Both the generated entry and registered component live outside the installation.
const modules = fileURLToPath(new URL('../../node_modules/', import.meta.url));
const serveUrl = await bundle({ entryPoint: entry, outDir: path.join(request.workDirectory, 'bundle'), rootDir: request.workDirectory, publicDir: request.publicDir || null, enableCaching: false, onProgress: () => {}, ignoreRegisterRootWarning: false,
  webpackOverride: config => ({ ...config, resolve: { ...config.resolve, modules: [modules, ...(config.resolve?.modules || ['node_modules'])] } }),
});
const chromiumOptions = { gl: 'swangle' };
const browserExecutable = request.mode === 'still' ? process.env.CONTENTLAB_BROWSER_EXECUTABLE || undefined : undefined;
const composition = await selectComposition({ serveUrl, id: 'ContentLabComponent', inputProps: request.props, chromiumOptions, browserExecutable, logLevel: 'error' });
if (request.mode === 'still') {
  await renderStill({ serveUrl, composition, inputProps: request.props, frame: request.frame,
    output: request.output, scale: request.scale || 0.5, chromiumOptions, browserExecutable,
    timeoutInMilliseconds: 30_000, logLevel: 'error' });
} else if (request.mode === 'video') {
  await renderMedia({ serveUrl, composition, inputProps: request.props, codec: 'h264', audioCodec: 'aac',
    outputLocation: request.output, scale: request.scale || 1, chromiumOptions, concurrency: 2,
    timeoutInMilliseconds: 30_000, logLevel: 'error' });
} else await renderFrames({ serveUrl, composition, imageFormat: 'png', muted: true, chromiumOptions, outputDir: request.output, inputProps: request.props, concurrency: 2, timeoutInMilliseconds: 30_000, imageSequencePattern: 'frame-[frame].[ext]', onStart: () => {}, onFrameUpdate: () => {}, logLevel: 'error' });
