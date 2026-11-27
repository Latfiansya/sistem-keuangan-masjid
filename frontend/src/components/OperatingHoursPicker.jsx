import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { CalendarDays, ChevronDown } from 'lucide-react'
import CustomTimePicker from './CustomTimePicker.jsx'
import {
  formatOperatingDays,
  formatOperatingHours,
  normalizeOperatingDays,
  OPERATING_DAYS,
  parseOperatingHours,
} from '../utils/operatingHours.js'
import { useFloatingPopover } from '../utils/useFloatingPopover.js'
import './CustomControls.css'

export default function OperatingHoursPicker({
  id = 'operating-hours',
  value = '',
  onChange,
  disabled = false,
  error = '',
  ariaDescribedBy,
}) {
  const generatedId = useId()
  const baseId = id || `operating-hours-${generatedId}`
  const daysMenuId = `${baseId}-days-menu`
  const [daysOpen, setDaysOpen] = useState(false)
  const [state, setState] = useState(() => parseOperatingHours(value))
  const lastEmittedRef = useRef(formatOperatingHours(parseOperatingHours(value)))

  useEffect(() => {
    const trimmed = String(value ?? '').trim()
    if (trimmed === lastEmittedRef.current) return
    const parsed = parseOperatingHours(trimmed)
    lastEmittedRef.current = formatOperatingHours(parsed)
    setState(parsed)
  }, [value])

  const closeDays = useCallback(() => setDaysOpen(false), [])
  const { triggerRef, popoverRef, style, portalTarget } = useFloatingPopover({
    open: daysOpen,
    onClose: closeDays,
    estimatedHeight: 280,
    minWidth: 250,
    matchTriggerWidth: false,
  })

  function emitChange(nextState) {
    setState(nextState)
    const formatted = formatOperatingHours(nextState)
    lastEmittedRef.current = formatted
    onChange?.(formatted, nextState)
  }

  function toggleDay(day) {
    const exists = state.days.includes(day)
    const nextDays = normalizeOperatingDays(
      exists ? state.days.filter((item) => item !== day) : [...state.days, day]
    )
    emitChange({ ...state, days: nextDays })
  }

  const daySummary = useMemo(() => formatOperatingDays(state.days), [state.days])
  const previewString = useMemo(() => formatOperatingHours(state), [state])
  const invalid = Boolean(error)

  const daysPopover = daysOpen && portalTarget ? createPortal(
    <div
      ref={popoverRef}
      id={daysMenuId}
      role="dialog"
      aria-label="Pilih hari operasional"
      className="custom-popover custom-hours-days-menu"
      style={style || { visibility: 'hidden' }}
    >
      <div className="custom-hours-days-actions">
        <button type="button" onClick={() => emitChange({ ...state, days: [...OPERATING_DAYS] })}>
          Pilih Semua
        </button>
        <button type="button" onClick={() => emitChange({ ...state, days: [] })}>
          Kosongkan
        </button>
      </div>
      <div className="custom-hours-days-list">
        {OPERATING_DAYS.map((day) => {
          const checked = state.days.includes(day)
          return (
            <label key={day} className="custom-hours-day-option">
              <input
                type="checkbox"
                checked={checked}
                onChange={() => toggleDay(day)}
              />
              <span>{day}</span>
            </label>
          )
        })}
      </div>
    </div>,
    portalTarget
  ) : null

  return (
    <div className="custom-hours-picker">
      <div className="custom-hours-grid">
        <div className="custom-control">
          <button
            ref={triggerRef}
            id={baseId}
            type="button"
            className="custom-control-trigger"
            aria-haspopup="dialog"
            aria-expanded={daysOpen}
            aria-controls={daysOpen ? daysMenuId : undefined}
            aria-label="Hari operasional"
            aria-invalid={invalid}
            aria-describedby={ariaDescribedBy}
            disabled={disabled}
            onClick={() => setDaysOpen((previous) => !previous)}
          >
            <span className="custom-control-leading" aria-hidden="true"><CalendarDays size={15} /></span>
            <span className={`custom-control-value${daySummary ? '' : ' is-placeholder'}`}>
              {daySummary || 'Pilih hari'}
            </span>
            <ChevronDown size={16} className={`custom-control-chevron${daysOpen ? ' is-open' : ''}`} aria-hidden="true" />
          </button>
          {daysPopover}
        </div>

        <CustomTimePicker
          id={`${baseId}-open`}
          value={state.openTime}
          placeholder="Jam buka"
          ariaLabel="Jam buka operasional"
          ariaInvalid={invalid}
          disabled={disabled}
          onChange={(openTime) => emitChange({ ...state, openTime })}
        />

        <CustomTimePicker
          id={`${baseId}-close`}
          value={state.closeTime}
          placeholder="Jam tutup"
          ariaLabel="Jam tutup operasional"
          ariaInvalid={invalid}
          disabled={disabled}
          onChange={(closeTime) => emitChange({ ...state, closeTime })}
        />

        <span className="custom-hours-unit" aria-label="Zona waktu WIB">WIB</span>
      </div>

      {previewString && !error && (
        <p className="custom-hours-preview">
          Format tersimpan: <strong>{previewString}</strong>
        </p>
      )}
    </div>
  )
}
