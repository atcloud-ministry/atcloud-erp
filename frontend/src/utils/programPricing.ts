interface ProgramPricingForm {
  isFree?: string;
  fullPriceTicket?: number;
  earlyBirdEnabled?: boolean;
  earlyBirdDiscount?: number;
  earlyBirdDeadline?: string;
}

// React Hook Form retains unmounted inputs. Only use the draft discount and
// date when the paid program explicitly offers Early Bird pricing.
export function getEarlyBirdPricing(form: ProgramPricingForm) {
  const enabled = form.isFree === "false" && form.earlyBirdEnabled;
  return {
    earlyBirdDiscount: enabled ? form.earlyBirdDiscount || 0 : 0,
    earlyBirdDeadline: enabled ? form.earlyBirdDeadline || "" : "",
  };
}

export function validateProgramPricing(form: ProgramPricingForm) {
  if (form.isFree === "true") return { isValid: true, invalidCount: 0 };

  const full = form.fullPriceTicket || 0;
  let invalidCount = full > 0 && full <= 100000 ? 0 : 1;
  if (form.earlyBirdEnabled) {
    const { earlyBirdDiscount, earlyBirdDeadline } = getEarlyBirdPricing(form);
    if (earlyBirdDiscount <= 0 || earlyBirdDiscount > full) invalidCount++;
    if (!earlyBirdDeadline) invalidCount++;
  }
  return { isValid: invalidCount === 0, invalidCount };
}
