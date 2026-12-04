import { expect, test } from 'bun:test';

import {
  createSourceGraph,
  projectDependencyGraphFromInspections,
} from '../../../dependencyGraph.js';

test('keeps dotted filesystem identities, evidence, and cycles distinct through the public projection', () => {
  const graph = projectDependencyGraphFromInspections(createLiteralSourceGraph(), [
    {
      id: 'literal',
      inspection: {
        rootPath: '',
        complete: true,
        directories: [],
        files: [],
        detection: {
          traits: new Set(),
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
      },
    },
  ]);
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  const dottedStem = nodes.get('package:literal:.#foo%2Ebar');
  const nestedPath = nodes.get('package:literal:.#foo.bar');
  expect(nodes.get('package:literal:.#dotted%2Edir')?.data.label).toBe('dotted.dir');
  expect(nodes.get('package:literal:.#dotted%2Edir.nested')?.data.parentPath).toBe('dotted%2Edir');
  expect(nodes.get('package:literal:.#%25literal')?.data.label).toBe('%literal');
  expect(dottedStem?.data.path).toBe('foo%2Ebar');
  expect(nestedPath?.data.path).toBe('foo.bar');
  const cycle = graph.edges.filter(
    ({ source, target }) =>
      (source === dottedStem?.id && target === nestedPath?.id) ||
      (source === nestedPath?.id && target === dottedStem?.id),
  );
  expect(cycle.map(({ data }) => data.weight)).toEqual([1, 1]);
  expect(
    cycle.flatMap(({ data }) => data.evidence.map(({ sourceFile }) => sourceFile)).sort(),
  ).toEqual(['foo.bar.ts', 'foo/bar/index.ts']);
});

/*** Construct portable source facts for literal segment projection coverage. */
function createLiteralSourceGraph() {
  const paths = [
    'app/[locale]/[...slug]/page.ts',
    'app/[locale]/[[...slug]]/page.ts',
    'dotted.dir/nested/index.ts',
    'foo.bar.ts',
    'foo/bar/index.ts',
    '%literal.ts',
  ];
  const relations = [
    [paths[0], paths[1]],
    [paths[1], paths[3]],
    [paths[2], paths[3]],
    [paths[3], paths[4]],
    [paths[4], paths[3]],
    [paths[5], paths[3]],
  ];
  return createSourceGraph({
    capabilities: [],
    nodes: paths.map((filePath) => ({
      data: {
        analyzerId: 'typescript',
        filePath,
        kind: 'file' as const,
        name: filePath,
        path: filePath,
        projectId: 'literal',
        semanticPath: `literal:${filePath}`,
      },
    })),
    edges: relations.map(([source, target]) => ({
      source: `literal:${source}`,
      target: `literal:${target}`,
      data: {
        kind: 'imports' as const,
        evidence: [
          { analyzerId: 'typescript', sourcePath: source ?? '', specifier: `./${target ?? ''}` },
        ],
      },
    })),
  });
}
