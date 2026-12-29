import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { ComponentRegistry } from './component-registry.js';

let root, registry;
beforeEach(async () => { root = await mkdtemp(path.join(os.tmpdir(), 'contentlab-registry-')); registry = new ComponentRegistry(root); });
afterEach(async () => { await rm(root, { recursive: true, force: true }); });

test('registra TSX autoral geral com React, Three e R3F, preservando código e schema', async () => {
  const source = `import React from 'react';
import {useCurrentFrame, spring, useVideoConfig} from 'remotion';
import {ThreeCanvas} from '@remotion/three';
import {Color} from 'three';
import {useThree} from '@react-three/fiber';
const colors = ['#ffffff', '#112233'].map(value => new Color(value));
export default function Scene() {
  const frame = useCurrentFrame(); const {fps, width, height} = useVideoConfig();
  return <div style={{opacity:spring({frame,fps})}}>
    {colors.map((color,i) => <svg key={i}><circle r={20} fill={'#'+color.getHexString()}/></svg>)}
    <ThreeCanvas width={width} height={height}><mesh rotation={[0,frame/10,0]}><boxGeometry/></mesh></ThreeCanvas>
    <p>fetch and process are just visible words</p>
  </div>;
}`;
  const result = await registry.register({id:'custom_test', source, exportName:'default', rights:'owned', propsSchema:{}});
  expect(result.exportName).toBe('default');
  expect((await registry.inspect('custom_test')).hash).toBe(result.hash);
  expect((await registry.list())[0].rights).toBe('owned');
});
test.each([
  'import fs from "node:fs"; export default function Scene(){return null}',
  'export default function Scene(){ return fetch("https://example.invalid") }',
  'export default function Scene(){ return import("other") }',
])('recusa módulos de host e APIs de rede explícitas', async source => {
  await expect(registry.register({ id: 'custom_bad', source })).rejects.toThrow(/não permitid/);
});
