# @ankhorage/dependency-graph

## 1.5.3

### Patch Changes

- 080f3e6: Preserve literal filesystem path segments when projecting dependency module identities.

## 1.5.2

### Patch Changes

- e8398e3: Exclude incidental package-cache trees from project analysis snapshots.

## 1.5.1

### Patch Changes

- 09f66ba: Reject non-declaration source graph nodes as feature evidence.

## 1.5.0

### Minor Changes

- e0d1baa: Expose deterministic, evidence-backed SourceGraph feature projections from explicit TypeScript `@feature <name>` declaration tags, with bounded queries and capability diagnostics.

## 1.4.1

### Patch Changes

- 13a6d60: Add canonical repository metadata.

## 1.4.0

### Minor Changes

- b8211fc: Add portable, validated project-analysis snapshots and canonical multi-project recomposition APIs.

## 1.3.1

### Patch Changes

- 93a207f: Preserve distinct TypeScript root-module identities in dependency projections.

## 1.3.0

### Minor Changes

- 3815bdd: Allow the dependency-graph API action to consume a bounded project inspection so applications can share one inspection across graph and other project views.

## 1.2.0

### Minor Changes

- 9960384: Expose dependency graph creation as the canonical `dependency-graph` API action through a new public
  `@ankhorage/dependency-graph/api` entrypoint.

## 1.1.1

### Patch Changes

- fd718bf: Resolve TypeScript compiler path aliases into canonical intrinsic source edges and preserve package dependency weights.

## 1.1.0

### Minor Changes

- 3d15669: Expose the existing package dependency projection for consumers that already analyzed a canonical source graph.

## 1.0.0

### Major Changes

- 9cf7ffb: Add a portable source graph with numeric identities, analyzer capability reports, indexed semantic queries, evidence-preserving rollups, and compact lossless serialization. Derive the existing dependency projection from the canonical graph for TypeScript, Java, Kotlin, Python, C++, and Delphi. Remove the superseded package-fragment analyzer API.

## 0.7.2

### Patch Changes

- eee8614: Classify TypeScript vendors only from declared dependency evidence and resolve Java/Kotlin intrinsic member imports from source-declared package ownership before falling back to unknown references.

## 0.7.1

### Patch Changes

- 6d555e3: Scope dependency-analysis focus packages to the selected root and root-declared workspaces while retaining unrelated nested package roots as analysis boundaries.

## 0.7.0

### Minor Changes

- 3587a10: Allow dependency analysis to consume existing Project Detector inspections without rescanning project roots, while keeping the path-based API as a convenience wrapper.

## 0.6.2

### Patch Changes

- 1a0544d: Select analyzer sources from Project Detector's released, pruned inspection file list so generated `.ankh` materialization stays out of dependency graphs, including projects with root-level source files.

## 0.6.1

### Patch Changes

- 7bda07e: Ignore the generated `.ankh` root during project inspection and dependency source collection so materialized Ankh artifacts do not interrupt graph analysis or become graph evidence.

## 0.6.0

### Minor Changes

- c037021: Add canonical Delphi unit/import dependency analysis.

## 0.5.0

### Minor Changes

- 7174cf6: Add canonical C++ include/dependency analysis.

## 0.4.0

### Minor Changes

- 668b594: Add canonical Python package/import dependency analysis.

## 0.3.0

### Minor Changes

- 836b3e2: Add canonical Kotlin package/import dependency analysis.

## 0.2.0

### Minor Changes

- f6d3ea2: Add canonical Java package/import dependency analysis alongside the existing TypeScript analyzer.

## 0.1.0

### Minor Changes

- b528b28: Add project-aware dependency graph analysis with a first TypeScript import analyzer.
