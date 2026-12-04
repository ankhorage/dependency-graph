import { rejects } from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { inspectProjectAsync } from '@ankhorage/project-detector/node';
import type { ProjectInspection } from '@ankhorage/project-detector/types';
import { expect, test } from 'bun:test';

import {
  createDependencyGraphAsync,
  createDependencyGraphFromInspectionsAsync,
  createDependencyGraphFromProjectAnalysisSnapshots,
  createProjectAnalysisSnapshotAsync,
  createSourceGraphAsync,
  createSourceGraphFromInspectionsAsync,
  deserializeProjectAnalysisSnapshot,
  projectDependencyGraphFromInspections,
  serializeProjectAnalysisSnapshot,
} from '../../../dependencyGraph.js';

test('matches filesystem analysis for an inspected TypeScript workspace', async () => {
  const root = await createFixtureAsync({
    'package.json': JSON.stringify({ name: 'root', workspaces: ['packages/*'] }),
    'packages/first/package.json': JSON.stringify({
      name: '@fixture/first',
      dependencies: { '@fixture/second': '^1.0.0', react: '^19.0.0' },
    }),
    'packages/first/src/index.ts':
      "import { second } from '@fixture/second';\nimport React from 'react';\nexport { second, React };\n",
    'packages/second/package.json': JSON.stringify({ name: '@fixture/second' }),
    'packages/second/src/index.ts': 'export const second = 2;\n',
  });

  try {
    await expectEquivalentGraphsAsync('workspace', root);
  } finally {
    await rm(root, { recursive: true });
  }
});

test('preserves root-module cycles separately from workspace package roots', async () => {
  const root = await createFixtureAsync({
    'package.json': JSON.stringify({
      name: '@fixture/root',
      workspaces: ['packages/*'],
    }),
    'a.ts': "import { b } from './b';\nexport const a = b;\n",
    'b.ts': "import { a } from './a';\nexport const b = a;\n",
    'packages/child/package.json': JSON.stringify({ name: '@fixture/child' }),
    'packages/child/index.ts': 'export const child = true;\n',
  });

  try {
    const graph = await createDependencyGraphAsync({
      projects: [{ id: 'fixture', rootPath: root }],
    });

    expect(graph.nodes.some(({ id }) => id === 'package:fixture:.')).toBe(true);
    expect(graph.nodes.some(({ id }) => id === 'package:fixture:.#a')).toBe(true);
    expect(graph.nodes.some(({ id }) => id === 'package:fixture:.#b')).toBe(true);
    expect(graph.nodes.some(({ id }) => id === 'package:fixture:packages/child')).toBe(true);
    expect(graph.edges.map(({ source, target }) => `${source}->${target}`).sort()).toEqual([
      'package:fixture:.#a->package:fixture:.#b',
      'package:fixture:.#b->package:fixture:.#a',
    ]);
  } finally {
    await rm(root, { recursive: true });
  }
});

test('resolves tsconfig path aliases as intrinsic source and package dependencies', async () => {
  const root = await createFixtureAsync({
    'package.json': JSON.stringify({ name: 'alias-fixture' }),
    'tsconfig.json': JSON.stringify({
      compilerOptions: { moduleResolution: 'bundler', paths: { '@/*': ['./src/*'] } },
    }),
    'src/index.ts': [
      "import { aliased } from '@/components/aliased';",
      "import { relative } from './components/relative';",
      'export { aliased, relative };',
    ].join('\n'),
    'src/components/aliased.ts': 'export const aliased = 1;\n',
    'src/components/relative.ts': 'export const relative = 2;\n',
  });

  try {
    const [sourceGraph, packageGraph] = await Promise.all([
      createSourceGraphAsync({ projects: [{ id: 'alias', rootPath: root }] }),
      createDependencyGraphAsync({ projects: [{ id: 'alias', rootPath: root }] }),
    ]);
    const nodes = new Map(sourceGraph.graph.nodes.map((node) => [node.id, node.data]));
    const imports = sourceGraph.graph.edges.filter(({ data }) => data.kind === 'imports');
    const targets = imports.map(({ target }) => nodes.get(target)?.filePath);
    expect(targets).toContain('src/components/aliased.ts');
    expect(targets).toContain('src/components/relative.ts');

    const projected = packageGraph.edges.find(({ data }) => data.weight === 2);
    expect(projected?.data.evidence.map(({ classification }) => classification)).toEqual([
      'intrinsic',
      'intrinsic',
    ]);
  } finally {
    await rm(root, { recursive: true });
  }
});

test('preserves literal filesystem segments in module identities across public projections', async () => {
  const root = await createLiteralSegmentsFixtureAsync();

  try {
    const inspection = await inspectProjectAsync(root);
    const snapshot = await createProjectAnalysisSnapshotAsync({ id: 'literal', rootPath: root });
    const restored = deserializeProjectAnalysisSnapshot(serializeProjectAnalysisSnapshot(snapshot));
    const projects = [{ id: 'literal', rootPath: root }] as const;
    const [fromFilesystem, fromInspection] = await Promise.all([
      createDependencyGraphAsync({ projects }),
      createDependencyGraphFromInspectionsAsync({ projects: [{ id: 'literal', inspection }] }),
    ]);
    const fromSnapshot = createDependencyGraphFromProjectAnalysisSnapshots([restored]);

    expect(fromInspection).toEqual(fromFilesystem);
    expect(fromSnapshot).toEqual(fromFilesystem);

    const nodes = new Map(fromFilesystem.nodes.map((node) => [node.id, node]));
    const optionalCatchAll = nodes.get('package:literal:.#app.[locale].[[%2E%2E%2Eslug]]');
    const catchAll = nodes.get('package:literal:.#app.[locale].[%2E%2E%2Eslug]');

    expect(optionalCatchAll?.data).toMatchObject({
      label: '[[...slug]]',
      path: 'app.[locale].[[%2E%2E%2Eslug]]',
      parentPath: 'app.[locale]',
    });
    expect(catchAll?.data).toMatchObject({
      label: '[...slug]',
      parentPath: 'app.[locale]',
    });
    expect(nodes.get('package:literal:.#app.[locale]')?.data.label).toBe('[locale]');
    expect(fromFilesystem.edges).toHaveLength(2);
    expect(fromFilesystem.edges.map(({ data }) => data.weight)).toEqual([1, 1]);
    expect(
      fromFilesystem.edges
        .flatMap(({ data }) => data.evidence)
        .map(({ sourceFile }) => sourceFile)
        .sort(),
    ).toEqual(['app/[locale]/[...slug]/page.ts', 'app/[locale]/[[...slug]]/page.ts']);
  } finally {
    await rm(root, { recursive: true });
  }
});

test('scopes focus packages to the root and declared workspaces only', async () => {
  const root = await createFixtureAsync({
    'package.json': JSON.stringify({ name: 'root', workspaces: ['packages/*'] }),
    'src/index.ts': 'export const rootValue = 1;\n',
    'packages/workspace/package.json': JSON.stringify({ name: '@fixture/workspace' }),
    'packages/workspace/src/index.ts': 'export const workspaceValue = 2;\n',
    'scripts/fixture/package.json': JSON.stringify({ name: '@fixture/nested-fixture' }),
    'scripts/fixture/src/index.ts': 'export const fixtureValue = 3;\n',
  });

  try {
    const inspection = await inspectProjectAsync(root);
    expect(inspection.packages.map(({ name }) => name).sort()).toEqual([
      '@fixture/nested-fixture',
      '@fixture/workspace',
      'root',
    ]);

    const graph = await createDependencyGraphFromInspectionsAsync({
      projects: [{ id: 'scoped', inspection }],
    });
    const focusNodes = graph.nodes.filter(({ data }) => data.kind === 'package' && data.focus);

    expect(focusNodes.map(({ data }) => data.label).sort()).toEqual(['@fixture/workspace', 'root']);
    expect(graph.nodes.some(({ id }) => id.includes('scripts.fixture'))).toBe(false);
    expect(graph.nodes.some(({ id }) => id === 'package:scoped:packages/workspace')).toBe(true);
  } finally {
    await rm(root, { recursive: true });
  }
});

test('matches filesystem analysis for an inspected Java project', async () => {
  const root = await createFixtureAsync({
    'pom.xml': [
      '<project>',
      '<modelVersion>4.0.0</modelVersion>',
      '<groupId>fixture</groupId>',
      '<artifactId>java-fixture</artifactId>',
      '<version>1.0.0</version>',
      '</project>',
    ].join(''),
    'src/main/java/com/example/app/App.java': [
      'package com.example.app;',
      'import com.example.shared.Value;',
      'import java.util.List;',
      'public class App {}',
      '',
    ].join('\n'),
    'src/main/java/com/example/shared/Value.java': [
      'package com.example.shared;',
      'public class Value {}',
      '',
    ].join('\n'),
  });

  try {
    await expectEquivalentGraphsAsync('java', root);
  } finally {
    await rm(root, { recursive: true });
  }
});

test('uses a supplied inspection without touching its missing root', async () => {
  const inspection = virtualInspection();

  const graph = await createDependencyGraphFromInspectionsAsync({
    projects: [{ id: 'virtual', inspection }],
  });

  expect(graph.nodes).toHaveLength(1);
  expect(graph.edges).toEqual([]);
});

test('rejects duplicate supplied project identities before analysis', async () => {
  const inspection = virtualInspection();

  await rejects(
    createDependencyGraphFromInspectionsAsync({
      projects: [
        { id: 'duplicate', inspection },
        { id: 'duplicate', inspection },
      ],
    }),
    /must be unique/u,
  );
});

/*** Compare path-based and pre-inspected analysis through the public package API. */
async function expectEquivalentGraphsAsync(id: string, root: string): Promise<void> {
  const inspection = await inspectProjectAsync(root);
  const [fromFilesystem, fromInspection] = await Promise.all([
    createDependencyGraphAsync({ projects: [{ id, rootPath: root }] }),
    createDependencyGraphFromInspectionsAsync({ projects: [{ id, inspection }] }),
  ]);
  const sourceGraph = await createSourceGraphFromInspectionsAsync({
    projects: [{ id, inspection }],
  });

  expect(fromInspection).toEqual(fromFilesystem);
  expect(projectDependencyGraphFromInspections(sourceGraph, [{ id, inspection }])).toEqual(
    fromInspection,
  );
}

/*** Build a complete inspection whose root deliberately does not exist on disk. */
function virtualInspection(): ProjectInspection {
  return {
    rootPath: path.join(os.tmpdir(), 'dependency-graph-intentionally-missing-root'),
    complete: true,
    directories: [],
    files: [],
    detection: {
      traits: new Set(['virtual']),
      languages: [],
      packageManagers: [],
      buildTools: [],
      findings: [],
      diagnostics: [],
    },
    packages: [],
    workspaces: [],
    manifests: [],
    diagnostics: [],
  };
}

/*** Create route fixtures whose literal dot segments must remain distinguishable from ancestry. */
function createLiteralSegmentsFixtureAsync(): Promise<string> {
  return createFixtureAsync({
    'package.json': JSON.stringify({ name: 'literal-segments' }),
    'tsconfig.json': JSON.stringify({ compilerOptions: { moduleResolution: 'bundler' } }),
    'app/[locale]/index.ts': 'export const locale = true;\n',
    'app/[locale]/[...slug]/page.ts': [
      "import { optional } from '../[[...slug]]/page';",
      'export { optional };',
    ].join('\n'),
    'app/[locale]/[[...slug]]/page.ts': [
      "import { catchAll } from '../[...slug]/page';",
      'export const optional = catchAll;',
    ].join('\n'),
  });
}

/*** Create an isolated filesystem fixture for inspection API tests. */
async function createFixtureAsync(files: Readonly<Record<string, string>>): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'dependency-graph-inspection-test-'));
  await Promise.all(
    Object.entries(files).map(async ([file, fileContent]) => {
      const target = path.join(root, file);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, fileContent);
    }),
  );
  return root;
}
