/**
 * Paid tier settings. Payments and licence keys are handled by Polar (polar.sh).
 * Everything here is public: the checkout link and the identifiers that the public
 * licence-validation endpoint needs. No access token is used or stored anywhere.
 */
export const PRO_CONFIG = {
  /** Page where PageLift Pro can be bought. */
  checkoutUrl: 'https://buy.polar.sh/polar_cl_VjcDkquytBUkm3p2HcxXwIxyb6sj3sN6jSlk5485xrE',
  /** Price shown on the upgrade button. */
  priceLabel: '$9 once',
  polar: {
    organizationId: '841db1f4-7f97-4282-8a31-067c508eedc2',
    benefitId: '68ee88c3-4718-4736-bd8e-1b4c2a81d2da',
    validateUrl: 'https://api.polar.sh/v1/customer-portal/license-keys/validate',
  },
};
