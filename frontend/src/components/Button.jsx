import { Link } from 'react-router'

export default function Button({ to, variant = 'solid', disabled = false, className = '', children, ...props }) {
  const classes = `action-button action-button--${variant}${className ? ` ${className}` : ''}`
  if (to && !disabled) {
    return <Link {...props} to={to} className={classes}>{children}</Link>
  }
  return <button {...props} type="button" className={classes} disabled={disabled}>{children}</button>
}
