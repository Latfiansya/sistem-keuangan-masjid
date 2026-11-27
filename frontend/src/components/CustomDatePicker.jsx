import { useCallback, useId, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import {
  CALENDAR_MONTH_NAMES,
  CALENDAR_WEEKDAYS,
  formatIsoToDisplayDate,
  getTodayIso,
  parseIsoDate,
  toIsoDate,
} from '../utils/customDate.js'
import { useFloatingPopover } from '../utils/useFloatingPopover.js'
import './CustomControls.css'

export default function CustomDatePicker({
  id,
  name,
  value = '',
  onChange,
  placeholder = 'DD/MM/YYYY',
  disabled = false,
  required = false,
  ariaLabel,
  ariaInvalid = false,
  ariaDescribedBy,
  min = '',
  max = '',
  clearable = false,
  className = '',
  compact = false,
}) {
  const generatedId = useId()
  const buttonId = id || `custom-date-${generatedId}`
  const dialogId = `${buttonId}-calendar`
  const [open, setOpen] = useState(false)
  const [pickerMode, setPickerMode] = useState('days') // 'days' | 'months' | 'years'
  const parsedValue = useMemo(() => parseIsoDate(value), [value])
  const [todayIso] = useState(() => getTodayIso())
  const [view, setView] = useState(() => {
    const initial = parseIsoDate(value) || parseIsoDate(todayIso)
    return { year: initial.year, month: initial.month }
  })

  function toggleOpen() {
    if (disabled) return
    if (!open) {
      const anchor = parseIsoDate(value) || parseIsoDate(todayIso)
      setView({ year: anchor.year, month: anchor.month })
      setPickerMode('days')
    }
    setOpen((previous) => !previous)
  }

  const close = useCallback(() => setOpen(false), [])
  const { triggerRef, popoverRef, style, portalTarget } = useFloatingPopover({
    open,
    onClose: close,
    estimatedHeight: 332,
    minWidth: 300,
    matchTriggerWidth: false,
  })

  function shiftMonth(delta) {
    setView((previous) => {
      const nextDate = new Date(previous.year, previous.month - 1 + delta, 1)
      return { year: nextDate.getFullYear(), month: nextDate.getMonth() + 1 }
    })
  }

  function isDateDisabled(iso) {
    if (min && iso < min) return true
    if (max && iso > max) return true
    return false
  }

  function pickDate(iso) {
    if (isDateDisabled(iso)) return
    onChange?.(iso)
    close()
    triggerRef.current?.focus({ preventScroll: true })
  }

  const calendarDays = useMemo(() => {
    const firstDayWeekday = new Date(view.year, view.month - 1, 1).getDay()
    const daysInMonth = new Date(view.year, view.month, 0).getDate()
    const prevMonthLastDate = new Date(view.year, view.month - 1, 0)
    const prevYear = prevMonthLastDate.getFullYear()
    const prevMonth = prevMonthLastDate.getMonth() + 1
    const prevDaysCount = prevMonthLastDate.getDate()

    const cells = []
    for (let i = firstDayWeekday - 1; i >= 0; i -= 1) {
      const day = prevDaysCount - i
      cells.push({ day, iso: toIsoDate(prevYear, prevMonth, day), outside: true })
    }
    for (let day = 1; day <= daysInMonth; day += 1) {
      cells.push({ day, iso: toIsoDate(view.year, view.month, day), outside: false })
    }
    const nextMonthDate = new Date(view.year, view.month, 1)
    const nextYear = nextMonthDate.getFullYear()
    const nextMonth = nextMonthDate.getMonth() + 1
    const remaining = (7 - (cells.length % 7)) % 7
    for (let day = 1; day <= remaining; day += 1) {
      cells.push({ day, iso: toIsoDate(nextYear, nextMonth, day), outside: true })
    }
    return cells
  }, [view.year, view.month])

  const yearOptions = useMemo(() => {
    const currentYear = parseIsoDate(todayIso)?.year || view.year
    const minYear = Math.min(view.year - 10, currentYear - 10, 2020)
    const maxYear = Math.max(view.year + 5, currentYear + 5)
    const list = []
    for (let y = minYear; y <= maxYear; y += 1) list.push(y)
    return list
  }, [view.year, todayIso])

  const displayText = parsedValue ? formatIsoToDisplayDate(value) : placeholder

  const popover = open && portalTarget ? createPortal(
    <div
      ref={popoverRef}
      id={dialogId}
      role="dialog"
      aria-label={ariaLabel || 'Pilih tanggal'}
      className="custom-popover custom-date-popover"
      style={style || { visibility: 'hidden' }}
    >
      <div className="custom-date-header">
        <button type="button" className="custom-date-nav" aria-label="Bulan sebelumnya" onClick={() => shiftMonth(-1)}>
          <ChevronLeft size={16} aria-hidden="true" />
        </button>
        <div className="custom-date-caption">
          <button
            type="button"
            aria-pressed={pickerMode === 'months'}
            onClick={() => setPickerMode((mode) => (mode === 'months' ? 'days' : 'months'))}
          >
            {CALENDAR_MONTH_NAMES[view.month - 1]}
          </button>
          <button
            type="button"
            aria-pressed={pickerMode === 'years'}
            onClick={() => setPickerMode((mode) => (mode === 'years' ? 'days' : 'years'))}
          >
            {view.year}
          </button>
        </div>
        <button type="button" className="custom-date-nav" aria-label="Bulan berikutnya" onClick={() => shiftMonth(1)}>
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      </div>

      {pickerMode === 'months' && (
        <div className="custom-date-quick-grid">
          {CALENDAR_MONTH_NAMES.map((label, index) => (
            <button
              key={label}
              type="button"
              className={`custom-date-quick-item${view.month === index + 1 ? ' is-selected' : ''}`}
              onClick={() => {
                setView((previous) => ({ ...previous, month: index + 1 }))
                setPickerMode('days')
              }}
            >
              {label.slice(0, 3)}
            </button>
          ))}
        </div>
      )}

      {pickerMode === 'years' && (
        <div className="custom-date-quick-grid custom-date-quick-grid--years">
          {yearOptions.map((y) => (
            <button
              key={y}
              type="button"
              className={`custom-date-quick-item${view.year === y ? ' is-selected' : ''}`}
              onClick={() => {
                setView((previous) => ({ ...previous, year: y }))
                setPickerMode('days')
              }}
            >
              {y}
            </button>
          ))}
        </div>
      )}

      {pickerMode === 'days' && (
        <>
          <div className="custom-date-weekdays" aria-hidden="true">
            {CALENDAR_WEEKDAYS.map((weekday) => <span key={weekday}>{weekday}</span>)}
          </div>
          <div className="custom-date-grid">
            {calendarDays.map((cell) => {
              const selected = cell.iso === value
              const today = cell.iso === todayIso
              const disabledDay = isDateDisabled(cell.iso)
              const classes = [
                'custom-date-day',
                cell.outside && 'is-outside',
                today && 'is-today',
                selected && 'is-selected',
              ].filter(Boolean).join(' ')
              return (
                <button
                  key={cell.iso}
                  type="button"
                  disabled={disabledDay}
                  className={classes}
                  aria-label={formatIsoToDisplayDate(cell.iso)}
                  aria-pressed={selected}
                  onClick={() => pickDate(cell.iso)}
                >
                  {cell.day}
                </button>
              )
            })}
          </div>
        </>
      )}

      <div className="custom-date-footer">
        <button type="button" disabled={isDateDisabled(todayIso)} onClick={() => pickDate(todayIso)}>
          Hari ini
        </button>
        {clearable && value && (
          <button
            type="button"
            className="custom-date-clear"
            onClick={() => {
              onChange?.('')
              close()
              triggerRef.current?.focus({ preventScroll: true })
            }}
          >
            Hapus
          </button>
        )}
      </div>
    </div>,
    portalTarget
  ) : null

  return (
    <div className={`custom-control custom-date${className ? ` ${className}` : ''}`}>
      {name && <input type="hidden" name={name} value={value ?? ''} required={required} />}
      <button
        ref={triggerRef}
        id={buttonId}
        type="button"
        data-field-focus={name || undefined}
        className={`custom-control-trigger${compact ? ' custom-control-trigger--compact' : ''}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? dialogId : undefined}
        aria-label={ariaLabel}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedBy}
        disabled={disabled}
        onClick={toggleOpen}
      >
        <span className={`custom-control-value${parsedValue ? '' : ' is-placeholder'}`}>{displayText}</span>
        <span className="custom-control-leading" aria-hidden="true"><CalendarDays size={16} /></span>
      </button>
      {popover}
    </div>
  )
}
