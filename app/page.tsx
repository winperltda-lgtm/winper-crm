"use client"

import React, { useEffect, useMemo, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"

type Stage = {
  id: string
  label: string
  isWon?: boolean
  isLost?: boolean
}

type Lead = {
  id: number
  nome: string
  email: string
  telefone: string
  stageId: string
  criadoEm: number
  extras: Record<string, string>
}

type SavedReport = {
  id: string
  createdAt: number
  kind: "manual" | "snapshot"
  status: "SAUDÁVEL" | "ATENÇÃO" | "CRÍTICO"
  score: number
  total: number
  pipeline: number
  won: number
  lost: number
  winRate: number
  lossRate: number
  gargaloText: string
  topMotivoText: string
  text: string

  // ✅ novos campos opcionais (não quebra históricos antigos)
  tag?: "oneclick" | "manual"
  variant?: "short" | "long"
  title?: string
}

type ActionItem = {
  id: string
  label: string
  done: boolean
}

const STORAGE_LEADS = "winper_leads"
const STORAGE_STAGES = "winper_stages"
const STORAGE_REPORTS = "winper_reports_v3"
const STORAGE_ACTIONS = "winper_actions_v1"
const STORAGE_NICHE = "winper_niche_v1"

const DEFAULT_STAGES: Stage[] = [
  { id: "novo", label: "Novo" },
  { id: "negociacao", label: "Negociação" },
  { id: "ganho", label: "Ganho", isWon: true },
  { id: "perdido", label: "Perdido", isLost: true },
]

const MOTIVOS_PERDA = ["Preço", "Sem resposta", "Sem fit", "Concorrente", "Sem urgência", "Outro"] as const

type NicheKey = "prestador" | "imobiliaria" | "clinica" | "saas" | "padrao"

type NicheOption = {
  key: NicheKey
  title: string
  subtitle: string
  stages: Stage[]
}

const NICHE_OPTIONS: NicheOption[] = [
  {
    key: "prestador",
    title: "Prestador de Serviços",
    subtitle: "Orçamento → Negociação → Fechamento",
    stages: [
      { id: "novo", label: "Novo" },
      { id: "contato", label: "Contato feito" },
      { id: "orcamento", label: "Orçamento enviado" },
      { id: "negociacao", label: "Negociação" },
      { id: "ganho", label: "Ganho", isWon: true },
      { id: "perdido", label: "Perdido", isLost: true },
    ],
  },
  {
    key: "imobiliaria",
    title: "Imobiliária",
    subtitle: "Qualificação → Visita → Proposta → Contrato",
    stages: [
      { id: "novo", label: "Novo" },
      { id: "qualificacao", label: "Qualificação" },
      { id: "visita", label: "Visita marcada" },
      { id: "proposta", label: "Proposta" },
      { id: "contrato", label: "Contrato" },
      { id: "ganho", label: "Ganho", isWon: true },
      { id: "perdido", label: "Perdido", isLost: true },
    ],
  },
  {
    key: "clinica",
    title: "Clínica",
    subtitle: "Agendamento → Compareceu → Retorno",
    stages: [
      { id: "novo", label: "Novo" },
      { id: "agendamento", label: "Agendamento" },
      { id: "confirmado", label: "Confirmado" },
      { id: "compareceu", label: "Compareceu" },
      { id: "retorno", label: "Retorno" },
      { id: "ganho", label: "Ganho", isWon: true },
      { id: "perdido", label: "Perdido", isLost: true },
    ],
  },
  {
    key: "saas",
    title: "SaaS",
    subtitle: "Qualificado → Demo → Trial → Pagante",
    stages: [
      { id: "lead", label: "Lead" },
      { id: "qualificado", label: "Qualificado" },
      { id: "demo", label: "Demo" },
      { id: "trial", label: "Trial" },
      { id: "pagante", label: "Pagante" },
      { id: "ganho", label: "Ganho", isWon: true },
      { id: "perdido", label: "Perdido", isLost: true },
    ],
  },
  {
    key: "padrao",
    title: "Padrão",
    subtitle: "Modelo simples (default)",
    stages: DEFAULT_STAGES,
  },
]

function clamp(n: number, min = 0, max = 100) {
  return Math.max(min, Math.min(max, n))
}

function formatBRDateTime(ts: number) {
  try {
    return new Date(ts).toLocaleString("pt-BR")
  } catch {
    return "-"
  }
}

function dayKey(ts: number) {
  const d = new Date(ts)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, "0")
  const dd = String(d.getDate()).padStart(2, "0")
  return `${y}-${m}-${dd}`
}

async function copyTextRobust(text: string) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {}

  try {
    const ta = document.createElement("textarea")
    ta.value = text
    ta.setAttribute("readonly", "true")
    ta.style.position = "fixed"
    ta.style.left = "-9999px"
    ta.style.top = "0"
    document.body.appendChild(ta)
    ta.focus()
    ta.select()
    ta.setSelectionRange(0, ta.value.length)

    const ok = document.execCommand("copy")
    document.body.removeChild(ta)
    return ok
  } catch {
    return false
  }
}

function downloadTextFile(filename: string, content: string) {
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

function downloadCSVFile(filename: string, csvContent: string) {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

function csvEscape(value: any) {
  const s = value === null || value === undefined ? "" : String(value)
  const needsQuotes = /[",\n\r;]/.test(s)
  const escaped = s.replace(/"/g, '""')
  return needsQuotes ? `"${escaped}"` : escaped
}

function loadReports(): SavedReport[] {
  try {
    const raw = localStorage.getItem(STORAGE_REPORTS)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function saveReport(r: SavedReport) {
  const all = loadReports()
  const next = [r, ...all].slice(0, 60)
  localStorage.setItem(STORAGE_REPORTS, JSON.stringify(next))
  return next
}

function loadActionsStore(): Record<string, ActionItem[]> {
  try {
    const raw = localStorage.getItem(STORAGE_ACTIONS)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === "object" ? parsed : {}
  } catch {
    return {}
  }
}

function saveActionsStore(store: Record<string, ActionItem[]>) {
  localStorage.setItem(STORAGE_ACTIONS, JSON.stringify(store))
}

// ✅ helpers para mapear etapas ao trocar nicho sem apagar leads
function normalizeLabel(s: string) {
  return (s ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, " ")
    .trim()
}

function buildStageIdMap(oldStages: Stage[], newStages: Stage[]) {
  const map: Record<string, string> = {}

  const newByNorm = new Map<string, string>()
  for (const ns of newStages) newByNorm.set(normalizeLabel(ns.label), ns.id)

  const newNormList = newStages.map((ns) => ({
    id: ns.id,
    norm: normalizeLabel(ns.label),
  }))

  for (const os of oldStages) {
    const oNorm = normalizeLabel(os.label)

    // 1) match exato por label
    const exact = newByNorm.get(oNorm)
    if (exact) {
      map[os.id] = exact
      continue
    }

    // 2) match parcial simples (contém)
    const partial = newNormList.find((n) => n.norm.includes(oNorm) || oNorm.includes(n.norm))?.id ?? null
    if (partial) {
      map[os.id] = partial
      continue
    }
  }

  return map
}

export default function Home() {
  const [leads, setLeads] = useState<Lead[]>([])
  const [stages, setStages] = useState<Stage[]>(DEFAULT_STAGES)

  // ✅ nicho (onboarding)
  const [niche, setNiche] = useState<NicheKey | null>(null)
  const [isNicheOpen, setIsNicheOpen] = useState(false)

  // ✅ trocar nicho sem zerar leads (toggle)
  const [nicheKeepLeads, setNicheKeepLeads] = useState(true)

  // ✅ Gerenciar etapas (CRUD)
  const [isStagesOpen, setIsStagesOpen] = useState(false)
  const [stagesDraft, setStagesDraft] = useState<Stage[]>([])
  const [newStageLabel, setNewStageLabel] = useState("")

  // ✅ Editar lead (modal)
  const [isEditOpen, setIsEditOpen] = useState(false)
  const [editingLeadId, setEditingLeadId] = useState<number | null>(null)
  const [editNome, setEditNome] = useState("")
  const [editEmail, setEditEmail] = useState("")
  const [editTelefone, setEditTelefone] = useState("")
  const [editStageId, setEditStageId] = useState<string>("")

  // ✅ Relatório 1-clique (modal)
  const [isOneClickOpen, setIsOneClickOpen] = useState(false)
  const [oneClickShort, setOneClickShort] = useState("")
  const [oneClickLong, setOneClickLong] = useState("")
  const [oneClickTab, setOneClickTab] = useState<"short" | "long">("short")

  // modal lead (novo)
  const [isLeadOpen, setIsLeadOpen] = useState(false)
  const [nome, setNome] = useState("")
  const [email, setEmail] = useState("")
  const [telefone, setTelefone] = useState("")
  const [stageIdForm, setStageIdForm] = useState<string>(DEFAULT_STAGES[0].id)

  // drag state (UI)
  const [dragOverStageId, setDragOverStageId] = useState<string | null>(null)

  // modal motivo de perda (drag/drop e edição)
  const [isLostModalOpen, setIsLostModalOpen] = useState(false)
  const [pendingLostLeadId, setPendingLostLeadId] = useState<number | null>(null)
  const [motivoPerda, setMotivoPerda] = useState<string>("")
  const [motivoOutro, setMotivoOutro] = useState<string>("")

  // ✅ confirmação reset total
  const [isResetConfirmOpen, setIsResetConfirmOpen] = useState(false)

  // feedback rápido
  const [msg, setMsg] = useState<string>("")
  const timer = useRef<number | null>(null)
  const flashMsg = (m: string) => {
    setMsg(m)
    if (timer.current) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setMsg(""), 1800)
  }

  // histórico de relatórios
  const [reports, setReports] = useState<SavedReport[]>([])
  const [activeReportText, setActiveReportText] = useState<string>("")

  // ✅ Ações do dia
  const [actions, setActions] = useState<ActionItem[]>([])
  const todayKey = useMemo(() => dayKey(Date.now()), [])

  // ================= FLAGS WON/LOST =================
  const wonStageIds = useMemo(() => {
    const set = new Set<string>()
    stages.forEach((st) => {
      if (st.isWon) set.add(st.id)
    })
    return set
  }, [stages])

  const lostStageIds = useMemo(() => {
    const set = new Set<string>()
    stages.forEach((st) => {
      if (st.isLost) set.add(st.id)
    })
    return set
  }, [stages])

  const isWonStage = (id: string) => wonStageIds.has(id)
  const isLostStage = (id: string) => lostStageIds.has(id)

  const primaryLostStageId = useMemo(() => {
    return stages.find((s) => s.isLost)?.id ?? "perdido"
  }, [stages])

  const stageLabelById = useMemo(() => {
    const map: Record<string, string> = {}
    stages.forEach((s) => {
      map[s.id] = s.label
    })
    return map
  }, [stages])

  // ================= LOAD / SAVE =================
  useEffect(() => {
    try {
      const n = localStorage.getItem(STORAGE_NICHE)
      if (n) setNiche(n as NicheKey)

      const l = localStorage.getItem(STORAGE_LEADS)
      const s = localStorage.getItem(STORAGE_STAGES)

      if (l) {
        const parsed = JSON.parse(l)
        if (Array.isArray(parsed)) setLeads(parsed)
      }

      if (s) {
        const parsed = JSON.parse(s)
        if (Array.isArray(parsed) && parsed.length) setStages(parsed)
      }
    } catch {}

    try {
      setReports(loadReports())
    } catch {}
  }, [])

  useEffect(() => {
    localStorage.setItem(STORAGE_LEADS, JSON.stringify(leads))
  }, [leads])

  useEffect(() => {
    localStorage.setItem(STORAGE_STAGES, JSON.stringify(stages))
  }, [stages])

  // ================= APLICAR NICHO (com toggle manter/limpar leads) =================
  const applyNicheTemplate = (key: NicheKey, opts?: { clearLeads?: boolean }) => {
    const option = NICHE_OPTIONS.find((o) => o.key === key) ?? NICHE_OPTIONS[NICHE_OPTIONS.length - 1]
    const nextStages = option.stages

    // snapshot do funil antigo (pra mapear)
    const oldStages = stages

    // atualiza funil
    setStages(nextStages)
    localStorage.setItem(STORAGE_STAGES, JSON.stringify(nextStages))

    // salva nicho
    localStorage.setItem(STORAGE_NICHE, key)
    setNiche(key)

    // atualiza stage do form
    setStageIdForm(nextStages[0]?.id ?? "novo")

    // limpar leads
    if (opts?.clearLeads) {
      setLeads([])
      localStorage.removeItem(STORAGE_LEADS)
      flashMsg(`✅ Nicho aplicado: ${option.title} (leads limpos)`)
      return
    }

    // manter leads: map stageId antigo -> novo
    const idMap = buildStageIdMap(oldStages, nextStages)
    const fallback = nextStages[0]?.id ?? "novo"
    setLeads((prev) =>
      prev.map((l) => {
        const mapped = idMap[l.stageId]
        return mapped ? { ...l, stageId: mapped } : { ...l, stageId: fallback }
      })
    )

    flashMsg(`✅ Nicho aplicado: ${option.title} (leads mantidos)`)
  }

  // ================= CRUD ETAPAS =================
  const slugifyStageId = (label: string) => {
    const base = label
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9\s-]/g, "")
      .replace(/\s+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "")

    return base || `etapa-${Date.now()}`
  }

  const uniqueStageId = (label: string, existing: Stage[]) => {
    const base = slugifyStageId(label)
    let id = base
    let i = 2
    const used = new Set(existing.map((s) => s.id))
    while (used.has(id)) {
      id = `${base}-${i}`
      i++
    }
    return id
  }

  const openStagesManager = () => {
    setStagesDraft(JSON.parse(JSON.stringify(stages)) as Stage[])
    setNewStageLabel("")
    setIsStagesOpen(true)
  }

  const ensureWonLostRules = (arr: Stage[]) => {
    const wonCount = arr.filter((s) => s.isWon).length
    const lostCount = arr.filter((s) => s.isLost).length

    const next = [...arr]

    if (wonCount === 0) {
      const idx = next.findIndex((s) => s.id === "ganho")
      if (idx >= 0) next[idx] = { ...next[idx], isWon: true, isLost: false }
      else if (next.length) next[next.length - 1] = { ...next[next.length - 1], isWon: true, isLost: false }
    }

    if (lostCount === 0) {
      const idx = next.findIndex((s) => s.id === "perdido")
      if (idx >= 0) next[idx] = { ...next[idx], isLost: true, isWon: false }
      else if (next.length >= 2) next[next.length - 2] = { ...next[next.length - 2], isLost: true, isWon: false }
      else if (next.length) next[0] = { ...next[0], isLost: true, isWon: false }
    }

    for (let i = 0; i < next.length; i++) {
      if (next[i].isWon && next[i].isLost) next[i] = { ...next[i], isLost: false }
    }

    return next
  }

  const draftRenameStage = (id: string, label: string) => {
    setStagesDraft((prev) => prev.map((s) => (s.id === id ? { ...s, label } : s)))
  }

  const draftMoveStage = (id: string, dir: "up" | "down") => {
    setStagesDraft((prev) => {
      const idx = prev.findIndex((s) => s.id === id)
      if (idx < 0) return prev
      const next = [...prev]
      const swapIdx = dir === "up" ? idx - 1 : idx + 1
      if (swapIdx < 0 || swapIdx >= next.length) return prev
      const tmp = next[idx]
      next[idx] = next[swapIdx]
      next[swapIdx] = tmp
      return next
    })
  }

  const draftDeleteStage = (id: string) => {
    setStagesDraft((prev) => {
      if (prev.length <= 2) {
        flashMsg("❌ Precisa ter pelo menos 2 etapas (Ganho e Perdido).")
        return prev
      }

      const target = prev.find((s) => s.id === id)
      if (!target) return prev

      const wonCount = prev.filter((s) => s.isWon).length
      const lostCount = prev.filter((s) => s.isLost).length
      if (target.isWon && wonCount <= 1) {
        flashMsg("❌ Não pode remover a única etapa de Ganho.")
        return prev
      }
      if (target.isLost && lostCount <= 1) {
        flashMsg("❌ Não pode remover a única etapa de Perdido.")
        return prev
      }

      return prev.filter((s) => s.id !== id)
    })
  }

  const draftSetWon = (id: string) => {
    setStagesDraft((prev) => {
      const next = prev.map((s) => ({
        ...s,
        isWon: s.id === id ? true : false,
        isLost: s.id === id ? false : s.isLost,
      }))
      return ensureWonLostRules(next)
    })
  }

  const draftSetLost = (id: string) => {
    setStagesDraft((prev) => {
      const next = prev.map((s) => ({
        ...s,
        isLost: s.id === id ? true : false,
        isWon: s.id === id ? false : s.isWon,
      }))
      return ensureWonLostRules(next)
    })
  }

  const draftAddStage = () => {
    const label = newStageLabel.trim()
    if (!label) return

    setStagesDraft((prev) => {
      const id = uniqueStageId(label, prev)
      const wonIdx = prev.findIndex((s) => s.isWon)
      const insertIdx = wonIdx >= 0 ? wonIdx : prev.length
      const next = [...prev]
      next.splice(insertIdx, 0, { id, label })
      return next
    })

    setNewStageLabel("")
  }

  const saveStagesFromDraft = () => {
    if (!stagesDraft.length) {
      flashMsg("❌ Nenhuma etapa definida.")
      return
    }

    const next = ensureWonLostRules(stagesDraft)

    setStages(next)
    localStorage.setItem(STORAGE_STAGES, JSON.stringify(next))

    const exists = next.some((s) => s.id === stageIdForm)
    if (!exists) setStageIdForm(next[0]?.id ?? "novo")

    const validIds = new Set(next.map((s) => s.id))
    const fallback = next[0]?.id ?? "novo"
    setLeads((prev) => prev.map((l) => (validIds.has(l.stageId) ? l : { ...l, stageId: fallback })))

    setIsStagesOpen(false)
    flashMsg("✅ Etapas atualizadas.")
  }

  // ================= EDITAR LEAD =================
  const openEditLead = (leadId: number) => {
    const lead = leads.find((l) => l.id === leadId)
    if (!lead) return

    setEditingLeadId(leadId)
    setEditNome(lead.nome ?? "")
    setEditEmail(lead.email ?? "")
    setEditTelefone(lead.telefone ?? "")
    setEditStageId(lead.stageId ?? (stages[0]?.id ?? "novo"))

    setIsEditOpen(true)
  }

  const closeEditLead = () => {
    setIsEditOpen(false)
    setEditingLeadId(null)
    setEditNome("")
    setEditEmail("")
    setEditTelefone("")
    setEditStageId("")
  }

  const saveEditLead = () => {
    if (!editingLeadId) return
    const nomeOk = editNome.trim()
    const emailOk = editEmail.trim()
    const telOk = editTelefone.trim()
    if (!nomeOk || !emailOk || !telOk) return

    const nextStage = editStageId || (stages[0]?.id ?? "novo")

    if (isLostStage(nextStage)) {
      setPendingLostLeadId(editingLeadId)
      setMotivoPerda("")
      setMotivoOutro("")
      setIsLostModalOpen(true)
      return
    }

    setLeads((prev) =>
      prev.map((l) => {
        if (l.id !== editingLeadId) return l
        const nextExtras = { ...(l.extras ?? {}) }
        if (!isLostStage(nextStage) && nextExtras["motivo_perda"]) delete nextExtras["motivo_perda"]
        return {
          ...l,
          nome: nomeOk,
          email: emailOk,
          telefone: telOk,
          stageId: nextStage,
        }
      })
    )

    closeEditLead()
    flashMsg("✅ Lead atualizado.")
  }

  // ================= KPIs =================
  const total = leads.length
  const fechados = useMemo(() => leads.filter((l) => isWonStage(l.stageId)).length, [leads, wonStageIds])
  const perdidos = useMemo(() => leads.filter((l) => isLostStage(l.stageId)).length, [leads, lostStageIds])
  const pipeline = Math.max(total - fechados - perdidos, 0)
  const winRate = fechados + perdidos === 0 ? 0 : Math.round((fechados / (fechados + perdidos)) * 100)
  const lossRate = total === 0 ? 0 : Math.round((perdidos / total) * 100)

  // ✅ GARGALO (somente etapas ativas)
  const gargalo = useMemo(() => {
    const etapasAtivas = stages.filter((s) => !s.isWon && !s.isLost)
    if (etapasAtivas.length === 0) return null

    const contagem: Record<string, number> = {}
    etapasAtivas.forEach((s) => (contagem[s.id] = 0))

    for (const l of leads) {
      if (isWonStage(l.stageId)) continue
      if (isLostStage(l.stageId)) continue
      if (contagem[l.stageId] === undefined) continue
      contagem[l.stageId]++
    }

    let maxId: string | null = null
    let max = 0
    for (const [id, c] of Object.entries(contagem)) {
      if (c > max) {
        max = c
        maxId = id
      }
    }

    if (!maxId || max === 0) return null
    const stage = stages.find((s) => s.id === maxId)

    return {
      stageId: maxId,
      label: stage?.label ?? maxId,
      count: max,
      perc: total ? Math.round((max / total) * 100) : 0,
    }
  }, [leads, stages, total, wonStageIds, lostStageIds])

  // ================= SCORE =================
  const score = useMemo(() => {
    let s = 0

    if (winRate >= 30) s += 40
    else if (winRate >= 15) s += 20

    if (lossRate <= 20) s += 20
    else if (lossRate <= 40) s += 10

    const gargaloPerc = gargalo?.perc ?? 0
    if (gargaloPerc > 0 && gargaloPerc <= 35) s += 20
    else if (gargaloPerc > 0 && gargaloPerc <= 55) s += 10

    if (pipeline >= 5) s += 20
    else if (pipeline >= 1) s += 10

    return clamp(s)
  }, [winRate, lossRate, gargalo, pipeline])

  const status: SavedReport["status"] = score >= 71 ? "SAUDÁVEL" : score >= 41 ? "ATENÇÃO" : "CRÍTICO"

  // ================= KANBAN BUCKETS =================
  const buckets = useMemo(() => {
    const map: Record<string, Lead[]> = {}
    stages.forEach((s) => (map[s.id] = []))

    const fallback = stages[0]?.id ?? "novo"

    for (const l of leads) {
      const sid = map[l.stageId] ? l.stageId : fallback
      map[sid].push(l)
    }

    for (const sid of Object.keys(map)) {
      map[sid] = map[sid].sort((a, b) => (b.criadoEm ?? 0) - (a.criadoEm ?? 0))
    }

    return map
  }, [leads, stages])

  // ================= RELATÓRIO AUTOMÁTICO (atual) =================
  const topMotivo = useMemo(() => {
    const perdas = leads.filter((l) => lostStageIds.has(l.stageId))
    if (perdas.length === 0) return null

    const freq = new Map<string, number>()
    for (const l of perdas) {
      const m = (l.extras?.motivo_perda ?? "").trim() || "Indefinido"
      freq.set(m, (freq.get(m) ?? 0) + 1)
    }

    let best: { motivo: string; count: number } | null = null
    for (const [motivo, count] of freq.entries()) {
      if (!best || count > best.count) best = { motivo, count }
    }
    return best
  }, [leads, lostStageIds])

  const gTxt = gargalo ? `${gargalo.label} (${gargalo.perc}% do total)` : "— (sem gargalo dominante)"
  const motivoTxt = topMotivo ? `${topMotivo.motivo} (${topMotivo.count})` : "—"

  const reportText = useMemo(() => {
    return [
      "RELATÓRIO — WINPER CRM",
      `Data: ${new Date().toLocaleString("pt-BR")}`,
      "",
      `Tipo: MANUAL/ATUAL`,
      `Status: ${status}`,
      `Score: ${score}/100`,
      `Leads totais: ${total}`,
      `Pipeline: ${pipeline}`,
      `Ganho: ${fechados}`,
      `Perdido: ${perdidos}`,
      `Win rate: ${winRate}%`,
      `Loss rate: ${lossRate}%`,
      "",
      `Gargalo: ${gTxt}`,
      `Motivo dominante de perda: ${motivoTxt}`,
    ].join("\n")
  }, [status, score, total, pipeline, fechados, perdidos, winRate, lossRate, gTxt, motivoTxt])

  useEffect(() => {
    setActiveReportText(reportText)
  }, [reportText])

  // ================= SNAPSHOT AUTOMÁTICO 1x/DIA =================
  useEffect(() => {
    if (total === 0) return

    const all = reports.length ? reports : loadReports()
    const today = dayKey(Date.now())
    const hasSnapshotToday = all.some((r) => r.kind === "snapshot" && dayKey(r.createdAt) === today)
    if (hasSnapshotToday) return

    const snapText = reportText.replace("Tipo: MANUAL/ATUAL", "Tipo: SNAPSHOT (AUTOMÁTICO)")

    const snap: SavedReport = {
      id: `snap-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      createdAt: Date.now(),
      kind: "snapshot",
      status,
      score,
      total,
      pipeline,
      won: fechados,
      lost: perdidos,
      winRate,
      lossRate,
      gargaloText: gTxt,
      topMotivoText: motivoTxt,
      text: snapText,
      tag: "manual",
      variant: "long",
      title: "Snapshot diário",
    }

    const next = saveReport(snap)
    setReports(next)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [total, status, score, pipeline, fechados, perdidos, winRate, lossRate, gTxt, motivoTxt])

  // ================= ✅ AÇÕES DO DIA (gera + salva por dia) =================
  const defaultActionsForToday = useMemo((): ActionItem[] => {
    let a1 = "Gerar 5 novos leads hoje (topo do funil)."
    let a2 = "Fazer follow-up nos leads ativos (D+1, D+3, D+7)."
    let a3 = "Registrar motivo em TODA perda (sem exceção)."

    if (pipeline === 0 && total > 0) {
      a1 = "Gerar 10 novos leads hoje (prospecção/indicação/DM)."
      a2 = "Reativar leads antigos: mandar mensagem curta e direta (3 contatos)."
      a3 = "Ajustar oferta em 1 frase (clara + prova + CTA)."
    } else if (gargalo && gargalo.perc >= 50 && pipeline > 0) {
      a1 = `Destravar a etapa "${gargalo.label}": follow-up em até ${Math.min(gargalo.count, 20)} leads.`
      a2 = `Criar checklist/roteiro para "${gargalo.label}" (perguntas + próxima ação).`
      a3 = "Definir SLA: responder em 10–30 min para novos leads."
    } else if (lossRate >= 40 && perdidos >= 3) {
      a1 = "Registrar motivo em 100% dos perdidos (agora)."
      a2 = "Criar resposta padrão por motivo (preço/concorrente/sem fit)."
      a3 = "Ajustar qualificação: evitar proposta para lead sem fit."
    } else if (winRate < 15 && fechados + perdidos >= 3) {
      a1 = "Melhorar proposta: prova + garantia + urgência (1 página)."
      a2 = "Nunca deixar lead parado: sempre definir próxima ação."
      a3 = "Separar etapa 'Proposta' para medir onde cai."
    } else if (winRate >= 30 && fechados >= 1) {
      a1 = "Manter follow-up padronizado (D+1, D+3, D+7)."
      a2 = "Aumentar topo: +20% volume de leads (sem perder qualidade)."
      a3 = "Aumentar ticket: 2 opções (bom/melhor)."
    }

    return [
      { id: "a1", label: `1) ${a1}`, done: false },
      { id: "a2", label: `2) ${a2}`, done: false },
      { id: "a3", label: `3) ${a3}`, done: false },
    ]
  }, [pipeline, total, gargalo, lossRate, perdidos, winRate, fechados])

  useEffect(() => {
    const store = loadActionsStore()
    const existing = store[todayKey]
    if (existing && Array.isArray(existing) && existing.length) {
      setActions(existing)
      return
    }
    const fresh = defaultActionsForToday
    store[todayKey] = fresh
    saveActionsStore(store)
    setActions(fresh)
  }, [todayKey, defaultActionsForToday])

  useEffect(() => {
    if (!actions.length) return
    const store = loadActionsStore()
    store[todayKey] = actions
    saveActionsStore(store)
  }, [actions, todayKey])

  const toggleAction = (id: string) => {
    setActions((prev) => prev.map((a) => (a.id === id ? { ...a, done: !a.done } : a)))
  }

  const resetTodayActions = () => {
    const fresh = defaultActionsForToday
    const store = loadActionsStore()
    store[todayKey] = fresh
    saveActionsStore(store)
    setActions(fresh)
    flashMsg("🔁 Ações do dia resetadas.")
  }

  const copyTodayActions = async () => {
    const txt = [
      "AÇÕES DO DIA — WINPER CRM",
      `Data: ${new Date().toLocaleString("pt-BR")}`,
      "",
      `Resumo: Pipeline ${pipeline} • Win ${winRate}% • Loss ${lossRate}% • Gargalo ${gTxt}`,
      "",
      ...actions.map((a) => `${a.done ? "[x]" : "[ ]"} ${a.label}`),
    ].join("\n")

    const ok = await copyTextRobust(txt)
    flashMsg(ok ? "✅ Ações copiadas!" : "❌ Falhou. Use copiar manual/baixar depois.")
  }

  // ================= EXPORT CSV =================
  const exportCSV = () => {
    const header = ["id", "nome", "email", "telefone", "stage_id", "stage_label", "status", "motivo_perda", "criado_em"]

    const rows = leads
      .slice()
      .sort((a, b) => (a.criadoEm ?? 0) - (b.criadoEm ?? 0))
      .map((l) => {
        const stageLabel = stageLabelById[l.stageId] ?? l.stageId
        const statusTxt = isWonStage(l.stageId) ? "GANHO" : isLostStage(l.stageId) ? "PERDIDO" : "PIPELINE"
        const motivo = (l.extras?.motivo_perda ?? "").trim()
        const criado = formatBRDateTime(l.criadoEm)

        return [l.id, l.nome ?? "", l.email ?? "", l.telefone ?? "", l.stageId ?? "", stageLabel, statusTxt, motivo, criado].map(csvEscape)
      })

    const csv = [header.map(csvEscape).join(";"), ...rows.map((r) => r.join(";"))].join("\n")
    const stamp = new Date().toISOString().slice(0, 10)
    downloadCSVFile(`winper-crm-leads-${stamp}.csv`, csv)
    flashMsg("⬇️ CSV exportado.")
  }

  // ================= BOTÕES RELATÓRIO (atual) =================
  const onCopyReport = async () => {
    const ok = await copyTextRobust(activeReportText)
    flashMsg(ok ? "✅ Copiado!" : "❌ Falhou. Use Baixar.")
  }

  const onDownloadReport = () => {
    const stamp = new Date().toISOString().slice(0, 10)
    downloadTextFile(`relatorio-winper-crm-${stamp}.txt`, activeReportText)
    flashMsg("⬇️ Baixado (.txt).")
  }

  const onSaveToHistory = () => {
    const r: SavedReport = {
      id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
      createdAt: Date.now(),
      kind: "manual",
      status,
      score,
      total,
      pipeline,
      won: fechados,
      lost: perdidos,
      winRate,
      lossRate,
      gargaloText: gTxt,
      topMotivoText: motivoTxt,
      text: reportText,
      tag: "manual",
      variant: "long",
      title: "Relatório atual",
    }
    const next = saveReport(r)
    setReports(next)
    flashMsg("💾 Salvo no histórico.")
  }

  // ================= ✅ RELATÓRIO 1-CLIQUE =================
  const inferMainProblem = () => {
    if (total === 0) return "Sem dados ainda (adicione leads)."
    if (pipeline === 0 && total > 0) return "Pipeline zerado (sem leads ativos em andamento)."
    if (gargalo && gargalo.perc >= 50 && pipeline > 0) return `Gargalo concentrado em "${gargalo.label}".`
    if (lossRate >= 40 && perdidos >= 3) return "Taxa de perda alta (provável problema de qualificação/oferta)."
    if (winRate < 15 && fechados + perdidos >= 3) return "Win rate baixo (problema de proposta/seguimento)."
    if (winRate >= 30 && fechados >= 1) return "Funil saudável (foco em escala controlada)."
    return "Funil em evolução (melhorar consistência de follow-up e topo)."
  }

  const oneClickPlan = () => {
    const plan: string[] = []
    const problem = inferMainProblem()

    if (total === 0) {
      plan.push("1) Cadastre pelo menos 10 leads para gerar diagnóstico real.")
      plan.push("2) Defina 1 etapa de qualificação (ex: 'Qualificação').")
      plan.push("3) Use follow-up em D+1, D+3 e D+7.")
      return { problem, plan }
    }

    if (pipeline === 0 && total > 0) {
      plan.push("1) Gerar 10 novos leads hoje (prospecção/DM/indicação).")
      plan.push("2) Reativar 3 leads antigos com mensagem curta (pergunta objetiva).")
      plan.push("3) Ajustar oferta em 1 frase: dor + prova + CTA.")
      return { problem, plan }
    }

    if (gargalo && gargalo.perc >= 50 && pipeline > 0) {
      plan.push(`1) Destravar "${gargalo.label}": fazer follow-up em ${Math.min(gargalo.count, 20)} leads.`)
      plan.push(`2) Criar um roteiro de 5 perguntas para "${gargalo.label}" e sempre definir próxima ação.`)
      plan.push("3) Criar SLA: responder em 10–30 min para novos leads.")
      return { problem, plan }
    }

    if (lossRate >= 40 && perdidos >= 3) {
      plan.push("1) Registrar motivo em 100% das perdas (padronizar).")
      plan.push("2) Criar resposta padrão por motivo (Preço/Concorrente/Sem fit).")
      plan.push("3) Ajustar qualificação: parar de enviar proposta para lead sem fit.")
      return { problem, plan }
    }

    if (winRate < 15 && fechados + perdidos >= 3) {
      plan.push("1) Reescrever proposta: prova + garantia + urgência (1 página).")
      plan.push("2) Nunca deixar lead parado: sempre marcar 'próxima ação' (data e horário).")
      plan.push("3) Separar etapa 'Proposta' para medir onde cai.")
      return { problem, plan }
    }

    if (winRate >= 30 && fechados >= 1) {
      plan.push("1) Manter follow-up padronizado (D+1, D+3, D+7).")
      plan.push("2) Aumentar topo em +20% (sem perder qualidade).")
      plan.push("3) Subir ticket: 2 opções (bom/melhor) e testar.")
      return { problem, plan }
    }

    plan.push("1) Aumentar volume de leads (mínimo 5/dia).")
    plan.push("2) Padronizar follow-up (D+1, D+3, D+7).")
    plan.push("3) Registrar motivo em toda perda.")
    return { problem, plan }
  }

  const buildOneClickReport = () => {
    const stamp = new Date().toLocaleString("pt-BR")
    const problem = inferMainProblem()
    const planObj = oneClickPlan()

    const short = [
      "WINPER CRM — RELATÓRIO 1-CLIQUE (CURTO)",
      `Data: ${stamp}`,
      `Status: ${status} (${score}/100)`,
      `Total: ${total} | Pipeline: ${pipeline} | Win: ${winRate}% | Loss: ${lossRate}%`,
      `Gargalo: ${gTxt}`,
      `Perdas (motivo): ${motivoTxt}`,
      "",
      `Diagnóstico: ${problem}`,
      "",
      "Plano (hoje):",
      `- ${planObj.plan[0] ?? "—"}`,
      `- ${planObj.plan[1] ?? "—"}`,
      `- ${planObj.plan[2] ?? "—"}`,
    ].join("\n")

    const long = [
      "WINPER CRM — RELATÓRIO 1-CLIQUE (EXECUTIVO)",
      `Data: ${stamp}`,
      "",
      "1) Visão Geral",
      `- Status: ${status}`,
      `- Score: ${score}/100`,
      `- Leads totais: ${total}`,
      `- Pipeline (ativos): ${pipeline}`,
      `- Ganhos: ${fechados}`,
      `- Perdidos: ${perdidos}`,
      `- Win rate: ${winRate}%`,
      `- Loss rate: ${lossRate}%`,
      "",
      "2) Diagnóstico",
      `- Gargalo: ${gTxt}`,
      `- Motivo dominante de perda: ${motivoTxt}`,
      `- Problema principal: ${problem}`,
      "",
      "3) Ações Recomendadas (prioridade)",
      `1) ${planObj.plan[0] ?? "—"}`,
      `2) ${planObj.plan[1] ?? "—"}`,
      `3) ${planObj.plan[2] ?? "—"}`,
      "",
      "4) Regra de execução",
      "- Todo lead precisa ter próxima ação definida (dia/hora).",
      "- Toda perda precisa ter motivo registrado.",
      "- Sem topo de funil não existe conversão no fim do funil.",
    ].join("\n")

    return { short, long }
  }

  const openOneClick = () => {
    const { short, long } = buildOneClickReport()
    setOneClickShort(short)
    setOneClickLong(long)
    setOneClickTab("short")
    setIsOneClickOpen(true)
    flashMsg("⚡ Relatório 1-clique gerado.")
  }

  const copyOneClick = async (which: "short" | "long") => {
    const text = which === "short" ? oneClickShort : oneClickLong
    const ok = await copyTextRobust(text)
    flashMsg(ok ? `✅ Copiado (${which})!` : "❌ Falhou. Use Baixar.")
  }

  const downloadOneClick = (which: "short" | "long") => {
    const text = which === "short" ? oneClickShort : oneClickLong
    const stamp = new Date().toISOString().slice(0, 10)
    downloadTextFile(`oneclick-winper-crm-${which}-${stamp}.txt`, text)
    flashMsg(`⬇️ Baixado (${which}).`)
  }

  const saveOneClickToHistory = (which: "short" | "long") => {
    const text = which === "short" ? oneClickShort : oneClickLong
    const r: SavedReport = {
      id: `oneclick-${which}-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      createdAt: Date.now(),
      kind: "manual",
      status,
      score,
      total,
      pipeline,
      won: fechados,
      lost: perdidos,
      winRate,
      lossRate,
      gargaloText: gTxt,
      topMotivoText: motivoTxt,
      text,
      tag: "oneclick",
      variant: which,
      title: which === "short" ? "1-clique (curto)" : "1-clique (executivo)",
    }
    const next = saveReport(r)
    setReports(next)
    flashMsg("💾 1-clique salvo no histórico.")
  }

  // ================= LEAD ACTIONS =================
  const clearLeadsOnly = () => {
    localStorage.removeItem(STORAGE_LEADS)
    location.reload()
  }

  const resetAll = () => {
    localStorage.removeItem(STORAGE_LEADS)
    localStorage.removeItem(STORAGE_STAGES)
    localStorage.removeItem(STORAGE_REPORTS)
    localStorage.removeItem(STORAGE_ACTIONS)
    localStorage.removeItem(STORAGE_NICHE)
    location.reload()
  }

  const saveLead = () => {
    if (!nome.trim() || !email.trim() || !telefone.trim()) return

    const novo: Lead = {
      id: Date.now(),
      nome: nome.trim(),
      email: email.trim(),
      telefone: telefone.trim(),
      stageId: stageIdForm,
      criadoEm: Date.now(),
      extras: {},
    }

    setLeads((prev) => [novo, ...prev])
    setIsLeadOpen(false)
    setNome("")
    setEmail("")
    setTelefone("")
    setStageIdForm(stages[0]?.id ?? "novo")
  }

  const deleteLead = (id: number) => {
    setLeads((prev) => prev.filter((l) => l.id !== id))
  }

  const updateLeadStage = (leadId: number, nextStageId: string) => {
    setLeads((prev) =>
      prev.map((l) => {
        if (l.id !== leadId) return l
        const nextExtras = { ...(l.extras ?? {}) }
        if (!isLostStage(nextStageId) && nextExtras["motivo_perda"]) delete nextExtras["motivo_perda"]
        return { ...l, stageId: nextStageId, extras: nextExtras }
      })
    )
  }

  const applyLostReason = () => {
    if (!pendingLostLeadId) return
    const motivoFinal = motivoPerda === "Outro" ? motivoOutro.trim() : (motivoPerda ?? "").trim()
    if (!motivoFinal) return

    setLeads((prev) =>
      prev.map((l) => {
        if (l.id !== pendingLostLeadId) return l
        const nextExtras = { ...(l.extras ?? {}) }
        nextExtras["motivo_perda"] = motivoFinal
        return { ...l, stageId: primaryLostStageId, extras: nextExtras }
      })
    )

    if (editingLeadId && pendingLostLeadId === editingLeadId) {
      closeEditLead()
    }

    setIsLostModalOpen(false)
    setPendingLostLeadId(null)
    setMotivoPerda("")
    setMotivoOutro("")
    flashMsg("✅ Perdido com motivo registrado.")
  }

  const cancelLostReason = () => {
    setIsLostModalOpen(false)
    setPendingLostLeadId(null)
    setMotivoPerda("")
    setMotivoOutro("")
  }

  // ================= DRAG & DROP =================
  const onDragStartLead = (e: React.DragEvent<HTMLDivElement>, leadId: number) => {
    e.dataTransfer.setData("text/plain", String(leadId))
    e.dataTransfer.effectAllowed = "move"
  }

  const onDragOverColumn = (e: React.DragEvent<HTMLDivElement>, stageId: string) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = "move"
    setDragOverStageId(stageId)
  }

  const onDragLeaveColumn = (stageId: string) => {
    setDragOverStageId((cur) => (cur === stageId ? null : cur))
  }

  const onDropColumn = (e: React.DragEvent<HTMLDivElement>, stageId: string) => {
    e.preventDefault()
    const raw = e.dataTransfer.getData("text/plain")
    const leadId = Number(raw)
    setDragOverStageId(null)
    if (!leadId || Number.isNaN(leadId)) return

    if (isLostStage(stageId)) {
      setPendingLostLeadId(leadId)
      setMotivoPerda("")
      setMotivoOutro("")
      setIsLostModalOpen(true)
      return
    }

    updateLeadStage(leadId, stageId)
  }

  // ✅ Se não tem nicho selecionado, mostra onboarding
  if (!niche) {
    return (
      <main className="min-h-screen bg-gray-50 flex items-center justify-center p-6">
        <div className="w-full max-w-3xl bg-white rounded-2xl shadow p-6">
          <div className="mb-4">
            <h1 className="text-2xl font-bold">Bem-vindo ao WINPER CRM</h1>
            <p className="text-sm text-gray-600 mt-1">Escolha seu nicho para carregar um funil pronto (você pode trocar depois).</p>
          </div>

          <div className="grid md:grid-cols-2 gap-3">
            {NICHE_OPTIONS.map((o) => (
              <button
                key={o.key}
                onClick={() => applyNicheTemplate(o.key, { clearLeads: true })}
                className="text-left rounded-xl border p-4 hover:bg-gray-50 transition"
              >
                <div className="font-semibold">{o.title}</div>
                <div className="text-xs text-gray-600 mt-1">{o.subtitle}</div>
              </button>
            ))}
          </div>

          <div className="flex justify-end gap-2 mt-5">
            <Button variant="secondary" onClick={() => applyNicheTemplate("padrao", { clearLeads: true })}>
              Pular (usar padrão)
            </Button>
          </div>
        </div>
      </main>
    )
  }

  const COL_MAX_H = "calc(100vh - 980px)"

  return (
    <main className="p-8 bg-gray-50 min-h-screen">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* HEADER */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div>
            <h1 className="text-3xl font-bold">WINPER CRM</h1>
            <p className="text-sm text-gray-600">Diagnóstico + Snapshot diário + Ações do dia.</p>
            {msg && <div className="mt-2 text-sm">{msg}</div>}
          </div>

          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setIsNicheOpen(true)}>
              Trocar nicho
            </Button>

            <Button variant="secondary" onClick={openStagesManager}>
              Gerenciar etapas
            </Button>

            <Button variant="secondary" onClick={exportCSV} disabled={leads.length === 0}>
              Exportar CSV
            </Button>

            <Button variant="secondary" onClick={clearLeadsOnly}>
              Limpar leads (manter histórico)
            </Button>

            <Button variant="destructive" onClick={() => setIsResetConfirmOpen(true)}>
              Reset total
            </Button>

            <Button onClick={() => setIsLeadOpen(true)}>Novo Lead</Button>
          </div>
        </div>

        {/* ✅ AÇÕES DO DIA */}
        <div className="bg-white rounded-xl shadow p-5">
          <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-3">
            <div>
              <h3 className="text-lg font-semibold">Ações do Dia ✅</h3>
              <p className="text-sm text-gray-600 mt-1">
                Data: <strong>{todayKey}</strong> • Marque o que foi feito (salva automaticamente).
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={copyTodayActions}>
                Copiar ações
              </Button>
              <Button variant="secondary" onClick={resetTodayActions}>
                Resetar hoje
              </Button>
            </div>
          </div>

          <div className="mt-4 space-y-2">
            {actions.map((a) => (
              <label key={a.id} className="flex items-center gap-3 p-3 rounded-lg border bg-gray-50 cursor-pointer select-none">
                <input type="checkbox" checked={a.done} onChange={() => toggleAction(a.id)} className="h-4 w-4" />
                <span className={"text-sm " + (a.done ? "line-through text-gray-500" : "text-gray-800")}>{a.label}</span>
              </label>
            ))}
          </div>
        </div>

        {/* KPI */}
        <div className="grid grid-cols-2 md:grid-cols-6 gap-4">
          <Card title="Total" value={total} />
          <Card title="Pipeline" value={pipeline} />
          <Card title="Ganho" value={fechados} />
          <Card title="Perdido" value={perdidos} />
          <Card title="Win Rate" value={`${winRate}%`} />
          <Card title="Score" value={`${score} - ${status}`} />
        </div>

        {/* ✅ RELATÓRIO 1-CLIQUE */}
        <div className="bg-white rounded-xl shadow p-5">
          <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-3">
            <div>
              <h3 className="text-lg font-semibold">Relatório 1-clique ⚡</h3>
              <p className="text-sm text-gray-600 mt-1">Gera resumo executivo + plano de ação (curto e longo) pronto pra copiar.</p>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button onClick={openOneClick} disabled={total === 0}>
                Gerar 1-clique
              </Button>
              <Button variant="secondary" onClick={() => setIsOneClickOpen(true)} disabled={!oneClickShort && !oneClickLong}>
                Abrir último
              </Button>
            </div>
          </div>

          {total === 0 && <div className="text-sm text-gray-500 mt-3">Adicione pelo menos 1 lead para gerar o 1-clique.</div>}

          {total > 0 && (
            <div className="mt-4 text-sm text-gray-700">
              <div>
                Diagnóstico atual: <strong>{inferMainProblem()}</strong>
              </div>
              <div className="text-xs text-gray-500 mt-1">Dica: o “curto” é perfeito pra WhatsApp. O “executivo” é pro dono/gestor.</div>
            </div>
          )}
        </div>

        {/* RELATÓRIO (atual) */}
        <div className="bg-white rounded-xl shadow p-5">
          <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-3">
            <div>
              <h3 className="text-lg font-semibold">Relatório (atual)</h3>
              <p className="text-sm text-gray-600 mt-1">
                Gargalo: <strong>{gTxt}</strong> • Motivo: <strong>{motivoTxt}</strong>
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={onCopyReport}>
                Copiar
              </Button>
              <Button variant="secondary" onClick={onDownloadReport}>
                Baixar .txt
              </Button>
              <Button onClick={onSaveToHistory}>Salvar manual</Button>
            </div>
          </div>

          <textarea className="w-full mt-4 h-[160px] rounded-md border p-3 text-xs font-mono" value={activeReportText} readOnly />

          {/* HISTÓRICO */}
          <div className="mt-4 border-t pt-4">
            <div className="text-sm font-semibold mb-2">Histórico (manual + snapshot + 1-clique)</div>

            {reports.length === 0 ? (
              <div className="text-sm text-gray-500">Nenhum relatório salvo ainda.</div>
            ) : (
              <div className="max-h-[260px] overflow-auto space-y-2 pr-1">
                {reports.map((r) => (
                  <div key={r.id} className="rounded-lg border p-3 hover:bg-gray-50">
                    <button
                      className="w-full text-left"
                      onClick={() => {
                        setActiveReportText(r.text)
                        flashMsg("📌 Relatório carregado.")
                      }}
                    >
                      <div className="flex items-center justify-between">
                        <div className="text-sm font-semibold">{formatBRDateTime(r.createdAt)}</div>
                        <div className="text-xs text-gray-600">
                          {r.score}/100 — {r.status}
                        </div>
                      </div>

                      <div className="text-xs text-gray-500 mt-1">
                        {r.kind === "snapshot" ? "📌 Snapshot" : r.tag === "oneclick" ? "⚡ 1-clique" : "✍️ Manual"}{" "}
                        {r.tag === "oneclick" && r.variant ? `• ${r.variant}` : ""} • Win {r.winRate}% • Loss {r.lossRate}% • Pipeline {r.pipeline}
                      </div>

                      {r.title && <div className="text-xs text-gray-600 mt-1">Título: {r.title}</div>}
                    </button>

                    <div className="mt-2 flex gap-2 justify-end">
                      <Button
                        variant="secondary"
                        className="h-8 px-3"
                        onClick={async () => {
                          const ok = await copyTextRobust(r.text)
                          flashMsg(ok ? "✅ Copiado (histórico)!" : "❌ Falhou. Use Baixar.")
                        }}
                      >
                        Copiar
                      </Button>
                      <Button
                        variant="secondary"
                        className="h-8 px-3"
                        onClick={() => {
                          const stamp = new Date(r.createdAt).toISOString().slice(0, 10)
                          downloadTextFile(`relatorio-winper-crm-${stamp}.txt`, r.text)
                          flashMsg("⬇️ Baixado (histórico).")
                        }}
                      >
                        Baixar
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* PIPELINE */}
        <div className="bg-white rounded-xl shadow p-5 space-y-4">
          <div>
            <h3 className="text-lg font-semibold">Pipeline (Kanban)</h3>
            <p className="text-sm text-gray-600">Arraste um lead e solte em outra etapa para mover.</p>
          </div>

          <div className="grid md:grid-cols-4 gap-4">
            {stages.map((s) => {
              const count = (buckets[s.id] ?? []).length
              const isDrop = dragOverStageId === s.id

              return (
                <div
                  key={s.id}
                  onDragOver={(e) => onDragOverColumn(e, s.id)}
                  onDragLeave={() => onDragLeaveColumn(s.id)}
                  onDrop={(e) => onDropColumn(e, s.id)}
                  className={"rounded-xl border overflow-hidden bg-gray-50 " + (isDrop ? "ring-2 ring-black" : "")}
                >
                  <div className="sticky top-0 z-10 bg-white border-b p-4">
                    <div className="flex items-center justify-between">
                      <div className="font-semibold">
                        {s.label} <span className="text-xs text-gray-500">({count})</span>
                      </div>
                      {(s.isWon || s.isLost) && (
                        <span className="text-[10px] px-2 py-1 rounded-full border bg-gray-50 text-gray-600">
                          {s.isWon ? "GANHO" : "PERDA"}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="p-4 space-y-2 overflow-y-auto" style={{ maxHeight: COL_MAX_H }}>
                    {(buckets[s.id] ?? []).map((l) => (
                      <div
                        key={l.id}
                        draggable
                        onDragStart={(e) => onDragStartLead(e, l.id)}
                        className="bg-white p-3 rounded shadow-sm text-sm cursor-grab active:cursor-grabbing"
                      >
                        <strong className="block">{l.nome}</strong>
                        <div className="text-gray-700">{l.email}</div>
                        <div className="text-gray-700">{l.telefone}</div>
                        <div className="text-xs text-gray-500 mt-1">Criado: {formatBRDateTime(l.criadoEm)}</div>

                        {isLostStage(l.stageId) && (l.extras?.motivo_perda ?? "").trim() && (
                          <div className="text-xs text-gray-600 mt-2">
                            Motivo: <strong>{l.extras.motivo_perda}</strong>
                          </div>
                        )}

                        <div className="flex gap-2 mt-3">
                          <Button variant="secondary" className="h-8 px-3" onClick={() => openEditLead(l.id)}>
                            Editar
                          </Button>
                          <Button variant="destructive" className="h-8 px-3" onClick={() => deleteLead(l.id)}>
                            Excluir
                          </Button>
                        </div>
                      </div>
                    ))}

                    {(buckets[s.id] ?? []).length === 0 && <div className="text-sm text-gray-500">Solte leads aqui.</div>}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {/* MODAL NOVO LEAD */}
      <Dialog open={isLeadOpen} onOpenChange={setIsLeadOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Novo Lead</DialogTitle>
          </DialogHeader>

          <div className="space-y-3">
            <Input placeholder="Nome *" value={nome} onChange={(e) => setNome(e.target.value)} />
            <Input placeholder="Email *" value={email} onChange={(e) => setEmail(e.target.value)} />
            <Input placeholder="Telefone *" value={telefone} onChange={(e) => setTelefone(e.target.value)} />

            <select value={stageIdForm} onChange={(e) => setStageIdForm(e.target.value)} className="w-full border rounded h-10 px-3 bg-white">
              {stages.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setIsLeadOpen(false)}>
                Cancelar
              </Button>
              <Button onClick={saveLead} disabled={!nome.trim() || !email.trim() || !telefone.trim()}>
                Salvar
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* MODAL EDITAR LEAD */}
      <Dialog open={isEditOpen} onOpenChange={(open) => (open ? setIsEditOpen(true) : closeEditLead())}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Editar Lead</DialogTitle>
          </DialogHeader>

          <div className="space-y-3">
            <Input placeholder="Nome *" value={editNome} onChange={(e) => setEditNome(e.target.value)} />
            <Input placeholder="Email *" value={editEmail} onChange={(e) => setEditEmail(e.target.value)} />
            <Input placeholder="Telefone *" value={editTelefone} onChange={(e) => setEditTelefone(e.target.value)} />

            <select value={editStageId} onChange={(e) => setEditStageId(e.target.value)} className="w-full border rounded h-10 px-3 bg-white">
              {stages.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={closeEditLead}>
                Cancelar
              </Button>
              <Button onClick={saveEditLead} disabled={!editNome.trim() || !editEmail.trim() || !editTelefone.trim()}>
                Salvar
              </Button>
            </div>

            <p className="text-xs text-gray-500">
              Regra: se você salvar o lead em uma etapa de <strong>Perdido</strong>, o motivo é obrigatório.
            </p>
          </div>
        </DialogContent>
      </Dialog>

      {/* MODAL MOTIVO DE PERDA */}
      <Dialog open={isLostModalOpen} onOpenChange={(open) => (open ? setIsLostModalOpen(true) : cancelLostReason())}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Motivo de perda (obrigatório)</DialogTitle>
          </DialogHeader>

          <div className="space-y-3">
            <p className="text-sm text-gray-600">
              Para mover o lead para <strong>Perdido</strong>, selecione o motivo.
            </p>

            <select value={motivoPerda} onChange={(e) => setMotivoPerda(e.target.value)} className="w-full border rounded h-10 px-3 bg-white">
              <option value="">Selecione...</option>
              {MOTIVOS_PERDA.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>

            {motivoPerda === "Outro" && <Input placeholder="Digite o motivo..." value={motivoOutro} onChange={(e) => setMotivoOutro(e.target.value)} />}

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={cancelLostReason}>
                Cancelar
              </Button>
              <Button onClick={applyLostReason} disabled={!motivoPerda || (motivoPerda === "Outro" && !motivoOutro.trim())}>
                Confirmar perda
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* MODAL TROCAR NICHO */}
      <Dialog open={isNicheOpen} onOpenChange={setIsNicheOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Escolher nicho</DialogTitle>
          </DialogHeader>

          {/* ✅ Toggle: manter / limpar */}
          <div className="flex items-center justify-between rounded-lg border p-3 bg-gray-50">
            <div>
              <div className="text-sm font-semibold">Ao trocar o nicho:</div>
              <div className="text-xs text-gray-600">
                {nicheKeepLeads ? "Manter leads e adaptar etapas" : "Limpar leads e começar do zero"}
              </div>
            </div>

            <label className="flex items-center gap-2 text-sm select-none cursor-pointer">
              <input
                type="checkbox"
                checked={nicheKeepLeads}
                onChange={(e) => setNicheKeepLeads(e.target.checked)}
                className="h-4 w-4"
              />
              Manter leads
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-3">
            {NICHE_OPTIONS.map((o) => (
              <button
                key={o.key}
                onClick={() => {
                  applyNicheTemplate(o.key, { clearLeads: !nicheKeepLeads })
                  setIsNicheOpen(false)
                }}
                className="text-left rounded-xl border p-4 hover:bg-gray-50 transition"
              >
                <div className="font-semibold">{o.title}</div>
                <div className="text-xs text-gray-600 mt-1">{o.subtitle}</div>
              </button>
            ))}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setIsNicheOpen(false)}>
              Fechar
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* MODAL GERENCIAR ETAPAS */}
      <Dialog open={isStagesOpen} onOpenChange={setIsStagesOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Gerenciar Etapas</DialogTitle>
          </DialogHeader>

          <div className="space-y-3">
            <div className="flex gap-2">
              <Input placeholder="Nova etapa (ex: Proposta)" value={newStageLabel} onChange={(e) => setNewStageLabel(e.target.value)} />
              <Button onClick={draftAddStage} disabled={!newStageLabel.trim()}>
                Adicionar
              </Button>
            </div>

            <div className="max-h-[360px] overflow-auto space-y-2 pr-1">
              {stagesDraft.map((s, idx) => (
                <div key={s.id} className="rounded-lg border p-3 bg-gray-50">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1">
                      <div className="text-[11px] text-gray-500 mb-1">
                        ID: <span className="font-mono">{s.id}</span>
                      </div>

                      <Input value={s.label} onChange={(e) => draftRenameStage(s.id, e.target.value)} />

                      <div className="flex flex-wrap gap-2 mt-2">
                        <Button variant={s.isWon ? "default" : "secondary"} className="h-8 px-3" onClick={() => draftSetWon(s.id)}>
                          {s.isWon ? "✅ Ganho" : "Marcar Ganho"}
                        </Button>

                        <Button variant={s.isLost ? "default" : "secondary"} className="h-8 px-3" onClick={() => draftSetLost(s.id)}>
                          {s.isLost ? "✅ Perdido" : "Marcar Perdido"}
                        </Button>
                      </div>
                    </div>

                    <div className="flex flex-col gap-2">
                      <Button variant="secondary" className="h-8 px-3" onClick={() => draftMoveStage(s.id, "up")} disabled={idx === 0}>
                        ↑
                      </Button>
                      <Button
                        variant="secondary"
                        className="h-8 px-3"
                        onClick={() => draftMoveStage(s.id, "down")}
                        disabled={idx === stagesDraft.length - 1}
                      >
                        ↓
                      </Button>
                      <Button variant="destructive" className="h-8 px-3" onClick={() => draftDeleteStage(s.id)}>
                        Excluir
                      </Button>
                    </div>
                  </div>
                </div>
              ))}

              {stagesDraft.length === 0 && <div className="text-sm text-gray-500">Nenhuma etapa.</div>}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                variant="secondary"
                onClick={() => {
                  setIsStagesOpen(false)
                  setStagesDraft([])
                  setNewStageLabel("")
                }}
              >
                Cancelar
              </Button>

              <Button onClick={saveStagesFromDraft} disabled={stagesDraft.length < 2}>
                Salvar alterações
              </Button>
            </div>

            <p className="text-xs text-gray-500">
              Regras: sempre existe 1 etapa de <strong>Ganho</strong> e 1 de <strong>Perdido</strong>. Se você excluir uma etapa, leads que estavam nela vão
              para a primeira etapa.
            </p>
          </div>
        </DialogContent>
      </Dialog>

      {/* MODAL CONFIRMAÇÃO RESET TOTAL */}
      <Dialog open={isResetConfirmOpen} onOpenChange={setIsResetConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>⚠️ Confirmar Reset Total</DialogTitle>
          </DialogHeader>

          <p className="text-sm text-gray-600">
            Isso vai apagar <strong>TODOS</strong> os dados do CRM:
            <br />
            leads, etapas, relatórios/snapshots e ações do dia.
            <br />
            <strong>Não dá pra desfazer.</strong>
          </p>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setIsResetConfirmOpen(false)}>
              Cancelar
            </Button>

            <Button
              variant="destructive"
              onClick={() => {
                setIsResetConfirmOpen(false)
                resetAll()
              }}
            >
              Sim, apagar tudo
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* ✅ MODAL RELATÓRIO 1-CLIQUE */}
      <Dialog open={isOneClickOpen} onOpenChange={setIsOneClickOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Relatório 1-clique ⚡</DialogTitle>
          </DialogHeader>

          <div className="flex gap-2">
            <Button variant={oneClickTab === "short" ? "default" : "secondary"} className="h-9 px-3" onClick={() => setOneClickTab("short")}>
              Curto (WhatsApp)
            </Button>
            <Button variant={oneClickTab === "long" ? "default" : "secondary"} className="h-9 px-3" onClick={() => setOneClickTab("long")}>
              Executivo (Gestor/Dono)
            </Button>
          </div>

          <textarea className="w-full mt-3 h-[220px] rounded-md border p-3 text-xs font-mono" value={oneClickTab === "short" ? oneClickShort : oneClickLong} readOnly />

          <div className="flex flex-wrap gap-2 justify-end">
            <Button variant="secondary" onClick={() => copyOneClick(oneClickTab)}>
              Copiar ({oneClickTab})
            </Button>
            <Button variant="secondary" onClick={() => downloadOneClick(oneClickTab)}>
              Baixar ({oneClickTab})
            </Button>
            <Button onClick={() => saveOneClickToHistory(oneClickTab)}>Salvar no histórico</Button>
          </div>

          <div className="text-xs text-gray-500 mt-2">Dica: salve o curto e o executivo no histórico para comparar evolução semana a semana.</div>
        </DialogContent>
      </Dialog>
    </main>
  )
}

function Card({ title, value }: { title: string; value: number | string }) {
  return (
    <div className="bg-white rounded-xl shadow p-4">
      <div className="text-xs text-gray-500">{title}</div>
      <div className="text-2xl font-bold">{value}</div>
    </div>
  )
}