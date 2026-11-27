import { useCallback, useId, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown } from 'lucide-react'
import { useFloatingPopover } from '../utils/useFloatingPopover.js'
import './CustomControls.css'

export default function CustomSelect({
  id,
  name,
  value = '',
  options = [],
  placeholder = 'Pilih...',
  disabled = false,
  required = false,
  ariaLabel,
  ariaInvalid = false,
  ariaDescribedBy,
  onChange,
  className = '',
  compact = false,
  leadingIcon = null,
}) {
  const generatedId = useId()
  const buttonId = id || `custom-select-${generatedId}`
  const listboxId = `${buttonId}-listbox`
  const [open, setOpen] = useState(false)
  const [highlightedIndex, setHighlightedIndex] = useState(-1)

  const normalizedOptions = options.map((item) =>
    typeof item === 'object' && item !== null
      ? { value: String(item.value ?? ''), label: String(item.label ?? item.value ?? ''), disabled: Boolean(item.disabled) }
      : { value: String(item), label: String(item), disabled: false }
  )

  const selectedOption = normalizedOptions.find((option) => option.value === String(value ?? ''))
  const close = useCallback(() => setOpen(false), [])

  const { triggerRef, popoverRef, style, portalTarget } = useFloatingPopover({
    open,
    onClose: close,
    estimatedHeight: Math.min(264, normalizedOptions.length * 40 + 16),
    minWidth: 140,
    matchTriggerWidth: true,
  })

  function openDropdown() {
    const selectedIdx = normalizedOptions.findIndex((option) => option.value === String(value ?? '') && !option.disabled)
    setHighlightedIndex(selectedIdx >= 0 ? selectedIdx : normalizedOptions.findIndex((option) => !option.disabled))
    setOpen(true)
  }

  function toggleDropdown() {
    if (disabled) return
    if (open) {
      close()
    } else {
      openDropdown()
    }
  }

  function selectValue(nextValue) {
    onChange?.(nextValue)
    close()
    triggerRef.current?.focus({ preventScroll: true })
  }

  function handleKeyDown(event) {
    if (disabled) return
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
        event.preventDefault()
        openDropdown()
      }
      return
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!normalizedOptions.length) return
      const step = event.key === 'ArrowDown' ? 1 : -1
      let next = highlightedIndex
      for (let i = 0; i < normalizedOptions.length; i += 1) {
        next = (next + step + normalizedOptions.length) % normalizedOptions.length
        if (!normalizedOptions[next].disabled) {
          setHighlightedIndex(next)
          break
        }
      }
    } else if (event.key === 'Home') {
      event.preventDefault()
      const first = normalizedOptions.findIndex((item) => !item.disabled)
      if (first >= 0) setHighlightedIndex(first)
    } else if (event.key === 'End') {
      event.preventDefault()
      for (let i = normalizedOptions.length - 1; i >= 0; i -= 1) {
        if (!normalizedOptions[i].disabled) {
          setHighlightedIndex(i)
          break
        }
      }
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      const option = normalizedOptions[highlightedIndex]
      if (option && !option.disabled) {
        selectValue(option.value)
      }
    } else if (event.key === 'Tab') {
      close()
    }
  }

  const menu = open && portalTarget ? createPortal(
    <ul
      ref={popoverRef}
      id={listboxId}
      role="listbox"
      aria-label={ariaLabel || placeholder}
      className="custom-popover custom-select-menu"
      style={style || { visibility: 'hidden' }}
    >
      {normalizedOptions.map((option, index) => {
        const isSelected = option.value === String(value ?? '')
        const isHighlighted = index === highlightedIndex
        return (
          <li key={`${option.value}-${index}`} role="presentation">
            <button
              type="button"
              role="option"
              aria-selected={isSelected}
              disabled={option.disabled}
              className={`custom-select-option${isHighlighted ? ' is-highlighted' : ''}`}
              onMouseEnter={() => setHighlightedIndex(index)}
              onClick={() => selectValue(option.value)}
            >
              <span>{option.label}</span>
              {isSelected && <Check size={15} aria-hidden="true" />}
            </button>
          </li>
        )
      })}
    </ul>,
    portalTarget
  ) : null

  return (
    <div className={`custom-control custom-select${className ? ` ${className}` : ''}`}>
      {name && <input type="hidden" name={name} value={value ?? ''} required={required} />}
      <button
        ref={triggerRef}
        id={buttonId}
        type="button"
        role="combobox"
        data-field-focus={name || undefined}
        className={`custom-control-trigger${compact ? ' custom-control-trigger--compact' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-label={ariaLabel}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedBy}
        disabled={disabled}
        onClick={toggleDropdown}
        onKeyDown={handleKeyDown}
      >
        {leadingIcon && <span className="custom-control-leading" aria-hidden="true">{leadingIcon}</span>}
        <span className={`custom-control-value${selectedOption ? '' : ' is-placeholder'}`}>
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDown size={16} className={`custom-control-chevron${open ? ' is-open' : ''}`} aria-hidden="true" />
      </button>
      {menu}
    </div>
  )
}
