import type { GraphEdge, GraphNode } from '@ankhorage/graph';
import { createGraph } from '@ankhorage/graph';

import type {
  DependencyGraph,
  DependencyGraphEdgeData,
  DependencyGraphNodeData,
  DependencyGraphPackage,
  DependencyImportEvidence,
  DependencyReferenceClassification,
} from '../../../types/dependencyGraph.js';
import type {
  SourceGraph,
  SourceNodeData,
  SourceRelationEvidence,
} from '../../../types/sourceGraph.js';
import { createFocusPackageNode } from './createFocusPackageNode.js';

/*** Derive the established module/package dependency view from canonical source facts. */
export function projectDependencyGraphFromSourceGraph(
  sourceGraph: SourceGraph,
  packages: readonly DependencyGraphPackage[],
  projects: readonly {
    readonly id: string;
    readonly packages: readonly { readonly rootPath: string }[];
  }[],
): DependencyGraph {
  const detectedRoots = new Map(
    projects.map(
      ({ id, packages: detected }) => [id, detected.map(({ rootPath }) => rootPath)] as const,
    ),
  );
  const nodes = new Map<string, GraphNode<DependencyGraphNodeData>>(
    packages.map((item) => [item.nodeId, createFocusPackageNode(item)]),
  );
  const edges = new Map<string, GraphEdge<DependencyGraphEdgeData>>();
  const sourceNodes = new Map(sourceGraph.graph.nodes.map((node) => [node.id, node.data]));
  const files = sourceGraph.graph.nodes.filter(
    ({ data }) => data.kind === 'file' && data.analyzerId !== undefined,
  );
  for (const { data } of files) {
    const owner = packageForFile(packages, detectedRoots, data);
    if (owner !== undefined) addModuleHierarchy(nodes, owner, modulePathForFile(data, owner));
  }
  for (const edge of sourceGraph.graph.edges) {
    if (edge.data.kind !== 'imports') continue;
    const source = sourceNodes.get(edge.source);
    const target = sourceNodes.get(edge.target);
    if (source === undefined || target === undefined) continue;
    const owner = packageForFile(packages, detectedRoots, source);
    if (owner === undefined || source.analyzerId === undefined) continue;
    const sourceId = moduleNodeId(owner, modulePathForFile(source, owner));
    const targetId = projectTarget(target, owner, packages, detectedRoots, nodes);
    if (targetId === undefined || targetId === sourceId) continue;
    addProjectedEdge(
      edges,
      sourceId,
      targetId,
      source.analyzerId,
      owner,
      edge.data.evidence,
      target,
    );
  }
  return createGraph({ nodes: [...nodes.values()], edges: [...edges.values()] });
}

/*** Select the deepest focus package root containing one project-relative source file. */
function packageForFile(
  packages: readonly DependencyGraphPackage[],
  detectedRoots: ReadonlyMap<string, readonly string[]>,
  file: SourceNodeData,
): DependencyGraphPackage | undefined {
  if (file.filePath === undefined) return undefined;
  const { filePath } = file;
  const detected =
    (detectedRoots.get(file.projectId) ?? ['.'])
      .filter((root) => root === '.' || filePath === root || filePath.startsWith(`${root}/`))
      .sort((left, right) => right.length - left.length)[0] ?? '.';
  if (!packages.some((item) => item.projectId === file.projectId && item.relativeRoot === detected))
    return undefined;
  return packages
    .filter(
      (item) =>
        item.projectId === file.projectId &&
        (item.relativeRoot === '.' ||
          filePath === item.relativeRoot ||
          filePath.startsWith(`${item.relativeRoot}/`)),
    )
    .sort((left, right) => right.relativeRoot.length - left.relativeRoot.length)[0];
}

/*** Read one module identity as lossless hierarchy segments from an analyzed source file. */
function modulePathForFile(file: SourceNodeData, owner: DependencyGraphPackage): readonly string[] {
  if (file.analyzerId !== 'typescript') return (file.packageName ?? '').split('.').filter(Boolean);
  const relative =
    owner.relativeRoot === '.'
      ? (file.filePath ?? '')
      : (file.filePath ?? '').slice(owner.relativeRoot.length + 1);
  const parts = relative.split('/').filter(Boolean);
  const directories = parts.slice(0, -1);
  if (directories.length > 0) return directories;
  const stem = relative.replace(/\.[^.]+$/u, '');
  return stem === '' ? [] : [stem];
}

/*** Create one module hierarchy from its lossless filesystem or logical package segments. */
function addModuleHierarchy(
  nodes: Map<string, GraphNode<DependencyGraphNodeData>>,
  owner: DependencyGraphPackage,
  modulePath: readonly string[],
): void {
  modulePath.forEach((part, index) => {
    const current = modulePath.slice(0, index + 1);
    const path = modulePathIdentity(current);
    const id = moduleNodeId(owner, current);
    if (nodes.has(id)) return;
    nodes.set(id, {
      id,
      data: {
        kind: 'module',
        classification: 'intrinsic',
        focus: true,
        label: part,
        projectId: owner.projectId,
        ...(owner.name === undefined ? {} : { packageName: owner.name }),
        path,
        parentPath: index === 0 ? '' : modulePathIdentity(modulePath.slice(0, index)),
      },
    });
  });
}

/*** Resolve canonical import targets to stable package/module projection identities. */
function projectTarget(
  target: SourceNodeData,
  sourceOwner: DependencyGraphPackage,
  packages: readonly DependencyGraphPackage[],
  detectedRoots: ReadonlyMap<string, readonly string[]>,
  nodes: Map<string, GraphNode<DependencyGraphNodeData>>,
): string | undefined {
  if (target.classification === 'vendor' || target.classification === 'unknown') {
    const name = target.packageName ?? target.name;
    const id = `${target.classification}:${name}`;
    if (!nodes.has(id))
      nodes.set(id, {
        id,
        data: {
          kind: 'package',
          classification: target.classification,
          focus: false,
          label: name,
          packageName: name,
        },
      });
    return id;
  }
  if (target.kind === 'package' && target.path !== undefined) {
    return packages.find(
      (item) => item.projectId === target.projectId && item.relativeRoot === target.path,
    )?.nodeId;
  }
  const owner =
    target.filePath === undefined ? sourceOwner : packageForFile(packages, detectedRoots, target);
  if (owner === undefined) return undefined;
  const modulePath =
    target.analyzerId === 'typescript' || target.kind === 'file'
      ? modulePathForFile(target, owner)
      : (target.packageName ?? '').split('.').filter(Boolean);
  addModuleHierarchy(nodes, owner, modulePath);
  return moduleNodeId(owner, modulePath);
}

/*** Add one canonical import to a weighted package edge with original evidence. */
function addProjectedEdge(
  edges: Map<string, GraphEdge<DependencyGraphEdgeData>>,
  sourceId: string,
  targetId: string,
  analyzerId: string,
  owner: DependencyGraphPackage,
  evidence: readonly SourceRelationEvidence[],
  target: SourceNodeData,
): void {
  const id = `${sourceId}->${targetId}`;
  const previous = edges.get(id);
  const classification: DependencyReferenceClassification =
    target.kind === 'package' && target.path !== undefined
      ? 'focus'
      : (target.classification ?? 'unknown');
  const observed = evidence.map((item): DependencyImportEvidence => ({
    sourceFile:
      owner.relativeRoot === '.'
        ? item.sourcePath
        : item.sourcePath.slice(owner.relativeRoot.length + 1),
    specifier: item.specifier ?? '',
    classification,
    declarations: item.declarations ?? [],
  }));
  edges.set(id, {
    id,
    source: sourceId,
    target: targetId,
    data: {
      kind: 'import',
      analyzerId,
      weight: (previous?.data.weight ?? 0) + observed.length,
      evidence: [...(previous?.data.evidence ?? []), ...observed],
    },
  });
}

/*** Encode one module segment without conflating literal dots with hierarchy separators. */
function encodeModuleSegment(segment: string): string {
  return segment.replaceAll('%', '%25').replaceAll('.', '%2E');
}

/*** Derive one stable readable module path from lossless hierarchy segments. */
function modulePathIdentity(modulePath: readonly string[]): string {
  return modulePath.map(encodeModuleSegment).join('.');
}

/*** Preserve readable package/module IDs while distinguishing encoded literal path segments. */
function moduleNodeId(owner: DependencyGraphPackage, modulePath: readonly string[]): string {
  const path = modulePathIdentity(modulePath);
  return path === '' ? owner.nodeId : `${owner.nodeId}#${path}`;
}
