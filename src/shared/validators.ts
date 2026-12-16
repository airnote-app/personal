import { z } from 'zod';

const hexColorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, 'validation.colorHex');

export const createNotebookSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'validation.notebookNameRequired')
    .max(80, 'validation.notebookNameMax'),
  icon: z.string().trim().min(1).max(16).optional(),
  color: hexColorSchema.optional(),
  createDefaultSection: z.boolean().optional().default(true),
  defaultSectionName: z.string().trim().min(1).max(80).optional(),
});

export const updateNotebookSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'validation.notebookNameEmpty')
    .max(80, 'validation.notebookNameMax')
    .optional(),
  icon: z.string().trim().min(1).max(16).optional(),
  color: hexColorSchema.optional(),
  sortOrder: z.number().int().min(0).optional(),
});

export const reorderIdsSchema = z.object({
  orderedIds: z.array(z.string().min(1)).min(1),
});

export const createSectionSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'validation.sectionNameRequired')
    .max(80, 'validation.sectionNameMax'),
  color: hexColorSchema.optional(),
});

export const updateSectionSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'validation.sectionNameEmpty')
    .max(80, 'validation.sectionNameMax')
    .optional(),
  color: hexColorSchema.optional(),
  sortOrder: z.number().int().min(0).optional(),
  notebookId: z.string().min(1).optional(),
});

export const createPageSchema = z.object({
  title: z.string().max(200).optional().default(''),
  parentPageId: z.string().min(1).nullable().optional().default(null),
  contentJson: z.string().optional(),
  contentText: z.string().optional(),
});

export const updatePageSchema = z.object({
  title: z.string().max(200).optional(),
  contentJson: z.string().optional(),
  contentText: z.string().optional(),
  isPinned: z.boolean().optional(),
  isDeleted: z.boolean().optional(),
  sectionId: z.string().min(1).optional(),
  parentPageId: z.string().min(1).nullable().optional(),
  sortOrder: z.number().int().min(0).optional(),
});

export const lockPasswordSchema = z
  .string()
  .min(4, 'validation.lockPasswordMin')
  .max(128, 'validation.lockPasswordMax');

export interface ValidationIssueDetail {
  path: string;
  key: string;
  params?: Record<string, string | number>;
}

export function extractZodValidationIssues(error: z.ZodError): ValidationIssueDetail[] {
  return error.issues.map((issue) => ({
    path: issue.path.join('.'),
    key: issue.message.startsWith('validation.') ? issue.message : 'validation.generic',
  }));
}

export function validationErrorDetails(error: z.ZodError): { issues: ValidationIssueDetail[] } {
  return { issues: extractZodValidationIssues(error) };
}
