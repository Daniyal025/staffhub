const sam = {
  id: 'u-sam',
  fullName: 'Sam Rivera',
  jobTitle: 'Service Desk Analyst',
  avatarUrl: null,
};

export const folder = (
  id: string,
  name: string,
  parentId: string | null,
  documentCount: number,
) => ({
  id,
  name,
  parentId,
  department: null,
  documentCount,
  createdAt: '2026-11-01T10:00:00.000Z',
});

export const version = (id: string, versionNo: number, fileName: string, sizeBytes = 2048) => ({
  id,
  versionNo,
  fileName,
  mime: 'application/pdf',
  sizeBytes,
  uploadedBy: sam,
  createdAt: `2026-12-0${versionNo}T10:00:00.000Z`,
});

/** A document as the list returns it, with overrides. */
export const documentItem = (
  id: string,
  title: string,
  overrides: Record<string, unknown> = {},
) => ({
  id,
  title,
  description: 'How we work.',
  folder: { id: 'f-policies', name: 'Policies' },
  department: null,
  current: version(`${id}-v1`, 1, `${id}.pdf`),
  updatedAt: '2026-12-01T10:00:00.000Z',
  ...overrides,
});
