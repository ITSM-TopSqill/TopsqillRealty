/** "street, city", without repeating the city when the street line already names it. */
export function addressLine(address?: string | null, city?: string | null): string {
  const street = address?.trim() ?? "", town = city?.trim() ?? "";
  return street.toLowerCase().includes(town.toLowerCase()) ? street || town : [street, town].filter(Boolean).join(", ");
}
