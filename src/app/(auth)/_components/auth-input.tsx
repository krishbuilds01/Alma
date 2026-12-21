import React from "react";

export interface AuthInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  icon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  onRightIconClick?: () => void;
  rightIconLabel?: string;
  label?: string;
  error?: string;
}

export function AuthInput({
  icon,
  rightIcon,
  onRightIconClick,
  rightIconLabel,
  label,
  error,
  className = "",
  id,
  ...props
}: AuthInputProps) {
  return (
    <div className="w-full">
      {label && (
        <label htmlFor={id} className="block text-xs font-medium text-deep mb-1.5">
          {label}
        </label>
      )}
      <div className="relative flex items-center">
        {icon && (
          <span
            aria-hidden="true"
            className="absolute left-3.5 text-body/55 pointer-events-none flex items-center justify-center"
          >
            {icon}
          </span>
        )}
        <input
          id={id}
          className={`w-full bg-white border ${
            error
              ? "border-rose-400 focus:border-rose-500 ring-1 ring-rose-100"
              : "border-[#DED4C5] focus:border-primary-600"
          } rounded-xl py-2.5 text-sm text-deep placeholder:text-body/50 focus:outline-none transition-[border-color,box-shadow] duration-150 ${
            icon ? "pl-10" : "pl-3.5"
          } ${rightIcon ? "pr-10" : "pr-3.5"} ${className}`}
          {...props}
        />
        {rightIcon && (
          <button
            type="button"
            onClick={onRightIconClick}
            aria-label={rightIconLabel}
            className="absolute right-3 text-body/60 hover:text-deep p-1 rounded-md"
          >
            {rightIcon}
          </button>
        )}
      </div>
      {error && <span className="block text-xs text-rose-600 mt-1">{error}</span>}
    </div>
  );
}
