import { classifiedCourseTitle, matchesClassifiedCourse } from "@/lib/courseClassification";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ExistingStudentForCreation } from "@/api/studentCreationPreflight";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Search, Key } from "lucide-react";
import { SigmaSpinner } from "@/components/ui/SigmaSpinner";
import { normalizeStudentRegistrationDetails } from "../../../../supabase/functions/_shared/student-registration-details";

interface Company {
  id: string;
  name: string;
  inn: string | null;
}

interface Course {
  id: string;
  source_course_id?: string | null;
  title: string;
  is_published: boolean;
}

interface StudentGroup {
  id: string;
  name: string;
}

export interface AddStudentInput {
  name: string;
  email: string;
  courseIds: string[];
  companyId: string;
  groupId: string;
  login: string;
  password: string;
  department?: string;
  job_position?: string;
  snils?: string;
  birth_date?: string;
  confirm_identity?: boolean;
}

interface AddStudentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  courses: Course[];
  companies: Company[];
  groups: StudentGroup[];
  groupsLoading?: boolean;
  groupsError?: boolean;
  onSubmit: (input: AddStudentInput) => void;
  isCreating: boolean;
  contextKey?: string;
  onCheckExisting?: (input: AddStudentInput, current: () => boolean) => Promise<ExistingStudentForCreation | null>;
  onOpenExisting?: (userId: string) => void;
}

const NO_GROUP_VALUE = "__no_group__";

export function AddStudentDialog({
  open,
  onOpenChange,
  courses,
  companies,
  groups,
  groupsLoading = false,
  groupsError = false,
  onSubmit,
  isCreating,
  contextKey = "default", onCheckExisting, onOpenExisting,
}: AddStudentDialogProps) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [courseIds, setCourseIds] = useState<string[]>([]);
  const [companyId, setCompanyId] = useState("");
  const [groupId, setGroupId] = useState("");
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [courseSearch, setCourseSearch] = useState("");
  const [department, setDepartment] = useState("");
  const [jobPosition, setJobPosition] = useState("");
  const [snils, setSnils] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [confirmIdentity, setConfirmIdentity] = useState(false);
  const [detailsError, setDetailsError] = useState("");
  const [checkingExisting, setCheckingExisting] = useState(false);
  const [existingConfirmation, setExistingConfirmation] = useState<{ student: ExistingStudentForCreation; input: AddStudentInput; key: string; context: string } | null>(null);
  const lookupEpoch = useRef(0);
  const intentKey = JSON.stringify([name, email, courseIds, companyId, groupId, login, password, department, jobPosition, snils, birthDate, confirmIdentity]);
  const currentIntent = useRef({ open, key: intentKey, context: contextKey });
  currentIntent.current = { open, key: intentKey, context: contextKey };
  useEffect(() => { lookupEpoch.current++; setCheckingExisting(false); setExistingConfirmation(null); }, [open, contextKey]);
  useEffect(() => { currentIntent.current.open = open; return () => { lookupEpoch.current++; currentIntent.current.open = false; }; }, []);

  useEffect(() => {
    if (open) {
      setName(""); setEmail(""); setCourseIds([]); setCompanyId(""); setGroupId("");
      setLogin(""); setPassword(""); setCourseSearch("");
      setDepartment(""); setJobPosition(""); setSnils(""); setBirthDate(""); setConfirmIdentity(false); setDetailsError("");
    }
  }, [open]);

  const coursesById = useMemo(() => new Map(courses.map(course => [course.id, course] as const)), [courses]);
  const publishedCourses = courses.filter(c => c.is_published);
  const filteredCourses = publishedCourses.filter(c => 
    matchesClassifiedCourse(c.title, courseSearch, c.id, c.source_course_id)
  );

  const selectedCourses = courseIds.map<Course>(id => coursesById.get(id) ?? { id, title: "Курс больше недоступен", is_published: false });

  const toggleCourse = (id: string) => {
    setCourseIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  };

  const generateRandomLogin = () => {
    const num = Math.floor(10000 + Math.random() * 90000);
    setLogin(`student_${num}`);
  };

  const generateRandomPassword = () => {
    const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    let pwd = '';
    for (let i = 0; i < 10; i++) pwd += chars.charAt(Math.floor(Math.random() * chars.length));
    setPassword(pwd);
  };

  const handleSubmit = async (confirmed = false) => {
    if (checkingExisting || isCreating) return;
    if (login && !/^[a-zA-Z0-9._-]+$/.test(login)) { setDetailsError("Логин может содержать только латинские буквы, цифры и знаки . _ -"); return; }
    if (password && password.length < 6) { setDetailsError("Пароль должен быть не короче 6 символов"); return; }
    if (selectedCourses.some(course => !course.is_published)) { setDetailsError("Один из выбранных курсов больше недоступен. Уберите его из списка выбранных перед добавлением ученика."); return; }
    const key = intentKey, context = contextKey, epoch = ++lookupEpoch.current;
    const current = () => lookupEpoch.current === epoch && currentIntent.current.open && currentIntent.current.key === key && currentIntent.current.context === context;
    try {
      const details = normalizeStudentRegistrationDetails({ department, job_position: jobPosition, snils, birth_date: birthDate, confirm_identity: confirmIdentity });
      const input = { name, email, courseIds: [...courseIds], companyId, groupId, login, password, ...details };
      setDetailsError(""); setCheckingExisting(true);
      const student = onCheckExisting ? await onCheckExisting(input, current) : null;
      if (!current()) return;
      if (student) {
        const sameConfirmation = confirmed && existingConfirmation?.key === key && existingConfirmation.context === context && JSON.stringify(existingConfirmation.student) === JSON.stringify(student);
        if (!sameConfirmation) { setExistingConfirmation({ student, input, key, context }); return; }
      } else if (confirmed) { setExistingConfirmation(null); setDetailsError("Карточка ученика изменилась. Повторите проверку перед добавлением."); return; }
      setExistingConfirmation(null);
      await onSubmit(student?.login ? { ...input, login: student.login } : input);
    } catch (error) {
      if (current()) setDetailsError(error instanceof Error ? error.message : "Не удалось проверить сведения ученика. Изменения не отправлены.");
    } finally { if (lookupEpoch.current === epoch) setCheckingExisting(false); }
  };
  const confirmation = existingConfirmation?.key === intentKey && existingConfirmation.context === contextKey ? existingConfirmation : null;

  return (
    <Dialog open={open} onOpenChange={(v) => {
      if (!v) {
        setName(""); setEmail(""); setCourseIds([]); setCompanyId(""); setGroupId("");
        setLogin(""); setPassword(""); setCourseSearch("");
      }
      onOpenChange(v);
    }}>
      <DialogContent className="rounded-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-display">Добавить ученика</DialogTitle>
          <DialogDescription>
            Создайте нового ученика, при необходимости сразу добавьте его в группу и назначьте курсы
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-4">
          <div className="space-y-2">
            <Label>ФИО *</Label>
            <Input placeholder="Иванов Иван Иванович" className="rounded-xl" value={name} onChange={e => setName(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Email (необязательно)</Label>
            <Input type="email" placeholder="ivan@example.com" className="rounded-xl" value={email} onChange={e => setEmail(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Логин (необязательно)</Label>
            <div className="flex gap-2">
              <Input placeholder="student_12345" className="rounded-xl flex-1" value={login} onChange={e => setLogin(e.target.value)} />
              <Button type="button" variant="outline" size="icon" className="rounded-xl shrink-0" onClick={generateRandomLogin} title="Сгенерировать">
                <Key className="w-4 h-4" />
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">Если не указан — создастся автоматически</p>
          </div>
          <div className="space-y-2">
            <Label>Пароль (необязательно)</Label>
            <div className="flex gap-2">
              <Input placeholder="••••••••" className="rounded-xl flex-1" value={password} onChange={e => setPassword(e.target.value)} />
              <Button type="button" variant="outline" size="icon" className="rounded-xl shrink-0" onClick={generateRandomPassword} title="Сгенерировать">
                <Key className="w-4 h-4" />
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">Если не указан — создастся автоматически</p>
          </div>
          {companies.length > 0 && (
            <div className="space-y-2">
              <Label>Компания (необязательно)</Label>
              <Select value={companyId} onValueChange={setCompanyId}>
                <SelectTrigger className="rounded-xl"><SelectValue placeholder="Выберите компанию" /></SelectTrigger>
                <SelectContent>
                  {companies.map(company => (
                    <SelectItem key={company.id} value={company.id}>
                      {company.name} {company.inn ? `(ИНН: ${company.inn})` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="new-student-department">Подразделение (необязательно)</Label>
            <Input id="new-student-department" value={department} maxLength={200} onChange={e => setDepartment(e.target.value)} placeholder="Например, участок № 2" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="new-student-job-position">Должность (необязательно)</Label>
            <Input id="new-student-job-position" value={jobPosition} maxLength={200} onChange={e => setJobPosition(e.target.value)} placeholder="Текущая должность сотрудника" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="new-student-snils">СНИЛС (необязательно)</Label>
            <Input id="new-student-snils" value={snils} onChange={e => setSnils(e.target.value)} placeholder="000-000-000 00" inputMode="numeric" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="new-student-birth-date">Дата рождения (необязательно)</Label>
            <Input id="new-student-birth-date" type="date" value={birthDate} onChange={e => setBirthDate(e.target.value)} />
          </div>
          <div className="space-y-1 rounded-xl border p-3">
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={confirmIdentity} onChange={e => setConfirmIdentity(e.target.checked)} className="mt-1" />
              Личность ученика проверена мной — подтвердить идентификацию
            </label>
            <p className="text-xs text-muted-foreground">Отметка сохраняет сотрудника и время проверки. Фотография при этом не создаётся.</p>
          </div>
          {detailsError && <p role="alert" className="text-sm text-destructive">{detailsError}</p>}
          <div className="space-y-2">
            <Label>Группа (необязательно)</Label>
            {groupsLoading ? (
              <div className="flex min-h-10 items-center gap-2 rounded-xl border border-border px-3 text-sm text-muted-foreground">
                <SigmaSpinner size="sm" /> Загружаем группы…
              </div>
            ) : groupsError ? (
              <p className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                Не удалось загрузить группы. Ученика всё равно можно создать без группы.
              </p>
            ) : groups.length > 0 ? (
              <Select
                value={groupId || NO_GROUP_VALUE}
                onValueChange={(value) => setGroupId(value === NO_GROUP_VALUE ? "" : value)}
              >
                <SelectTrigger className="rounded-xl" aria-label="Группа ученика">
                  <SelectValue placeholder="Выберите группу" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_GROUP_VALUE}>Без группы</SelectItem>
                  {groups.map(group => (
                    <SelectItem key={group.id} value={group.id}>{group.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <p className="rounded-xl border border-border bg-muted/30 p-3 text-sm text-muted-foreground">
                Групп пока нет. Ученик будет создан без группы — добавить его можно будет позже.
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              Группа помогает вести поток и документы. Зачисление на курсы настраивается отдельно ниже.
            </p>
          </div>
          <div className="space-y-2">
            <Label>Курсы (необязательно) {courseIds.length > 0 && <span className="text-primary ml-1">({courseIds.length})</span>}</Label>
            <div className="rounded-xl border border-border bg-muted/30 p-3 space-y-2" role="region" aria-label="Выбранные курсы">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-medium">Будут назначены: {selectedCourses.length}</p>
                {selectedCourses.length > 0 && <Button type="button" variant="ghost" size="sm" className="rounded-lg" onClick={() => setCourseIds([])} disabled={isCreating}>Очистить выбор</Button>}
              </div>
              {selectedCourses.length === 0 ? <p className="text-xs text-muted-foreground">Без назначения курсов. Добавить их можно позже в карточке ученика.</p> : <ul className="space-y-1">
                {selectedCourses.map(course => <li key={course.id} className="flex items-start justify-between gap-2 text-sm"><span>{classifiedCourseTitle(course.title, course.id, course.source_course_id)}{!course.is_published && " — больше недоступен"}</span><Button type="button" variant="ghost" size="sm" className="shrink-0 rounded-lg" aria-label={`Убрать курс: ${classifiedCourseTitle(course.title, course.id, course.source_course_id)}`} onClick={() => toggleCourse(course.id)} disabled={isCreating}>Убрать</Button></li>)}
              </ul>}
              <p className="text-xs text-muted-foreground">Поиск ниже меняет список на экране и сохраняет уже выбранные курсы. Перед добавлением проверьте этот список.</p>
            </div>
            {publishedCourses.length > 5 && (
              <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input placeholder="Поиск курса..." value={courseSearch} onChange={e => setCourseSearch(e.target.value)} className="pl-10 rounded-xl" />
              </div>
            )}
            <div className="border border-border rounded-xl p-2 space-y-1 max-h-[200px] overflow-y-auto">
              {filteredCourses.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-3">Курсы не найдены</p>
              ) : (
                filteredCourses.map(course => {
                  const checked = courseIds.includes(course.id);
                  return (
                    <label key={course.id} className={`flex items-center gap-3 p-2 rounded-lg cursor-pointer transition-colors ${checked ? 'bg-primary/10' : 'hover:bg-secondary/50'}`}>
                      <input type="checkbox" checked={checked} disabled={isCreating} onChange={() => toggleCourse(course.id)} className="h-4 w-4 rounded border-primary text-primary focus:ring-primary" />
                      <span className="text-sm">{classifiedCourseTitle(course.title, course.id, course.source_course_id)}</span>
                    </label>
                  );
                })
              )}
            </div>
          </div>
          {confirmation && <div role="region" aria-label="Подтверждение существующего ученика" className="rounded-xl border border-border bg-muted/30 p-4 space-y-3">
            <p className="font-medium">Этот ученик уже существует: {confirmation.student.full_name}{confirmation.student.login ? ` (${confirmation.student.login})` : ""}.</p>
            <p className="text-sm">Его ранее назначенные курсы сохранятся. Выбранные сейчас курсы будут добавлены к ним; новая учётная запись не создаётся.</p>
            <div className="text-sm"><p className="font-medium">Ранее назначенные курсы: {confirmation.student.courses.length}</p>{confirmation.student.courses.length > 0 ? <ul className="mt-1 list-disc pl-5 space-y-1">{confirmation.student.courses.map(course => <li key={course.id}>{classifiedCourseTitle(course.title, course.id, coursesById.get(course.id)?.source_course_id)}</li>)}</ul> : <p>В этой организации курсы не найдены.</p>}</div>
            <p className="text-sm">Выбрано сейчас: {selectedCourses.length}. Группа и заполненные сведения будут сохранены по текущей форме.</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" className="rounded-xl" disabled={checkingExisting || isCreating} onClick={() => void handleSubmit(true)}>Подтвердить добавление к существующему</Button>
              {onOpenExisting && <Button type="button" variant="outline" className="rounded-xl" disabled={checkingExisting || isCreating} onClick={() => { setExistingConfirmation(null); onOpenExisting(confirmation.student.user_id); }}>Открыть карточку ученика</Button>}
              <Button type="button" variant="ghost" className="rounded-xl" disabled={checkingExisting || isCreating} onClick={() => setExistingConfirmation(null)}>Отмена</Button>
            </div>
          </div>}
          {!confirmation && <Button className="w-full btn-gradient rounded-xl" onClick={() => void handleSubmit()} disabled={isCreating || checkingExisting}>
            {isCreating || checkingExisting ? (<><SigmaSpinner size="sm" className="mr-2" />{isCreating ? "Добавление..." : "Проверяем ученика..."}</>) : "Добавить ученика"}
          </Button>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
