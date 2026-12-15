import type { LearningProgressRun } from "@/lib/learningProgress";

export type AtlasCourse = {
  id: string; title: string; organization_id?: string | null;
  landing_content?: unknown; duration?: string | null; cover_image_url?: string | null;
};
export type AtlasLesson = {
  id: string; title: string; type: string; module_id?: string | null; module_title?: string;
};

export function hasAtlas(course?: AtlasCourse | null) {
  const config = (course?.landing_content as {learning_atlas?: {enabled?: unknown; version?: unknown}} | null)?.learning_atlas;
  return config?.version === 1 && config.enabled === true;
}

// A display preference never grants access. Use only a previously verified learner run.
export function atlasScope(course: AtlasCourse, route: string | undefined, actor: string | undefined,
  run: LearningProgressRun | null | undefined, effective: string | null | undefined, org: string | null | undefined) {
  if (!hasAtlas(course) || !route || route !== course.id || !actor || actor !== effective ||
      !org || org !== course.organization_id || !run?.enrollmentId || run.courseId !== route ||
      run.userId !== actor || typeof run.epoch !== "string" || !/^(0|[1-9][0-9]*)$/.test(run.epoch)) return null;
  return JSON.stringify([org, actor, route, run.enrollmentId, run.epoch]);
}

export function chapterGroups(lessons: AtlasLesson[]) {
  const groups: {id: string; name: string; indices: number[]}[] = [];
  lessons.forEach((item,i) => {
    const last = groups[groups.length-1];
    if (!last || last.id !== (item.module_id || "")) groups.push({
      id:item.module_id || "", name:item.module_title?.trim() || (item.module_id ? "Раздел " + (groups.length+1) : "Занятия"),indices:[i],
    });
    else last.indices.push(i);
  });
  return groups;
}

// Only a simple text diagram with an explicit legend. Never derive answers from a test.
export function observationGrid(source?: string | null) {
  if (!source || source.length > 30000 || /[<>]/.test(source) ||
    !/●\s+След различим\.\s+\?\s+Участок снимка размыт\./iu.test(source)) return null;
  const rows = source.split(/\r?\n/).filter(s=>/^\s*(?:[А-Я]\d+\s+[●?]\s*){3}$/u.test(s));
  if (rows.length !== 2) return null;
  const points = rows.flatMap(row=>Array.from(row.matchAll(/([А-Я]\d+)\s+([●?])/gu), m=>({label:m[1],blurred:m[2]==="?"})));
  return new Set(points.map(p=>p.label)).size === 6 && points.filter(p=>p.blurred).length===1 ? points : null;
}
