import { useMemo } from 'react'
import { Clock } from 'lucide-react'
import CustomSelect from './CustomSelect.jsx'
import { normalizeTimeString, OPERATING_TIME_OPTIONS } from '../utils/operatingHours.js'

export default function CustomTimePicker({
  id,
  name,
  value = '',
  placeholder = 'Pilih jam',
  disabled = false,
  ariaLabel,
  ariaInvalid = false,
  ariaDescribedBy,
  onChange,
  compact = false,
}) {
  const normalizedValue = normalizeTimeString(value)

  const options = useMemo(() => {
    const base = [...OPERATING_TIME_OPTIONS]
    if (normalizedValue && !base.includes(normalizedValue)) {
      base.push(normalizedValue)
      base.sort()
    }
    return base.map((slot) => ({ value: slot, label: slot }))
  }, [normalizedValue])

  return (
    <CustomSelect
      id={id}
      name={name}
      value={normalizedValue}
      options={options}
      placeholder={placeholder}
      disabled={disabled}
      ariaLabel={ariaLabel}
      ariaInvalid={ariaInvalid}
      ariaDescribedBy={ariaDescribedBy}
      onChange={onChange}
      compact={compact}
      leadingIcon={<Clock size={15} />}
    />
  )
}
