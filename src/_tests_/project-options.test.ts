import { describe, it, expect } from 'vitest';
import {
  applyCreatedProject,
  normalizeProjectOption,
  reconcileProjectOptions,
  unresolvedPinnedProjects,
  upsertProjectOption,
} from '../framework/infra-setup/project-options';

const createdLro = {
  name: 'operations/projects/create/123',
  done: true,
  response: {
    projectId: 'my-new-project',
    name: 'My New Project',
    lifecycleState: 'ACTIVE',
    projectNumber: '987654321',
  },
};

describe('project-options — newly created GCP project stays in the selector', () => {
  it('normalizes a projects.create LRO response to the dropdown shape', () => {
    expect(normalizeProjectOption(createdLro)).toEqual({
      projectId: 'my-new-project',
      name: 'My New Project',
      lifecycleState: 'ACTIVE',
    });
    // Fallback when the LRO carries no wrapped resource yet.
    expect(normalizeProjectOption({ name: 'operations/1', done: false }, {
      projectId: 'my-new-project',
      name: 'My New Project',
      lifecycleState: 'ACTIVE',
    })).toEqual({
      projectId: 'my-new-project',
      name: 'My New Project',
      lifecycleState: 'ACTIVE',
    });
    expect(normalizeProjectOption(null)).toBeNull();
  });

  it('adds the created project immediately and auto-selects it', () => {
    const prior = [{ projectId: 'existing-proj', name: 'Existing', lifecycleState: 'ACTIVE' }];
    const transition = applyCreatedProject({
      projects: prior,
      pinnedProjects: [],
      createdProject: createdLro,
    });

    expect(transition.selectedProjectId).toBe('my-new-project');
    expect(transition.projects).toEqual([
      { projectId: 'existing-proj', name: 'Existing', lifecycleState: 'ACTIVE' },
      { projectId: 'my-new-project', name: 'My New Project', lifecycleState: 'ACTIVE' },
    ]);
    expect(transition.pinnedProjects).toEqual([
      { projectId: 'my-new-project', name: 'My New Project', lifecycleState: 'ACTIVE' },
    ]);
  });

  it('dedupes if the created project somehow already appears in the options', () => {
    const transition = applyCreatedProject({
      projects: [{ projectId: 'my-new-project', name: 'Old label', lifecycleState: 'ACTIVE' }],
      pinnedProjects: [],
      createdProject: createdLro,
    });
    expect(transition.projects).toEqual([
      { projectId: 'my-new-project', name: 'My New Project', lifecycleState: 'ACTIVE' },
    ]);
  });

  it('keeps the just-created project when projects.list omits it (eventual consistency)', () => {
    const pinned = [{ projectId: 'my-new-project', name: 'My New Project', lifecycleState: 'ACTIVE' }];
    const serverList = [{ projectId: 'existing-proj', name: 'Existing', lifecycleState: 'ACTIVE' }];

    const merged = reconcileProjectOptions(serverList, pinned);
    expect(merged.map((p) => p.projectId)).toEqual(['existing-proj', 'my-new-project']);
    expect(merged[1]).toEqual({ projectId: 'my-new-project', name: 'My New Project', lifecycleState: 'ACTIVE' });
    expect(unresolvedPinnedProjects(pinned, serverList)).toEqual(pinned);
  });

  it('prefers the canonical server entry once projects.list includes the project, without duplicates', () => {
    const pinned = [{ projectId: 'my-new-project', name: 'My New Project', lifecycleState: 'ACTIVE' }];
    const serverList = [
      { projectId: 'existing-proj', name: 'Existing', lifecycleState: 'ACTIVE' },
      { projectId: 'my-new-project', name: 'My New Project', lifecycleState: 'ACTIVE', projectNumber: '987654321' },
    ];

    const merged = reconcileProjectOptions(serverList, pinned);
    expect(merged).toHaveLength(2);
    expect(merged.filter((p) => p.projectId === 'my-new-project')).toHaveLength(1);
    expect(merged[1]).toEqual({ projectId: 'my-new-project', name: 'My New Project', lifecycleState: 'ACTIVE' });
    expect(unresolvedPinnedProjects(pinned, serverList)).toEqual([]);
  });

  it('preserves existing options and pins when a refresh fails', () => {
    const prev = [
      { projectId: 'existing-proj', name: 'Existing', lifecycleState: 'ACTIVE' },
      { projectId: 'my-new-project', name: 'My New Project', lifecycleState: 'ACTIVE' },
    ];
    const merged = reconcileProjectOptions(prev, [{ projectId: 'second-created', name: 'Second Created', lifecycleState: 'ACTIVE' }]);
    expect(merged.map((p) => p.projectId)).toEqual(['existing-proj', 'my-new-project', 'second-created']);
    expect(upsertProjectOption(merged, null)).toHaveLength(3);
  });
});
