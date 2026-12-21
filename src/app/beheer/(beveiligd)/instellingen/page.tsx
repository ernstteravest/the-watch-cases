import type { Metadata } from "next";
import { can, requireAdmin } from "@/lib/admin/auth";
import { loadInvoiceSettings } from "@/lib/admin/settings";
import { settingsProblem } from "@/lib/invoices/settings-schema";
import { BusinessForm, InvoicingForm } from "@/components/beheer/settings-forms";

export const metadata: Metadata = { title: "Instellingen" };

export default async function SettingsPage() {
  const { admin, db } = await requireAdmin("settings.read");
  const editable = can(admin, "settings.manage");
  const { business, invoicing } = await loadInvoiceSettings(db);
  const problem = settingsProblem(business, invoicing);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-3xl font-bold">Instellingen</h1>
        <p className="mt-2 max-w-3xl text-body">
          De gegevens op uw facturen. Zodra ze compleet zijn, krijgt elke betaalde bestelling automatisch een factuur met een
          doorlopend nummer. Een uitgegeven factuur verandert nooit meer: wijzigingen hier gelden alleen voor nieuwe facturen.
          {!editable && " Alleen de eigenaar kan deze gegevens wijzigen."}
        </p>
        <p
          role="status"
          className={problem ? "mt-3 max-w-3xl rounded-card border border-[#e9d3a8] bg-[#fbf0dc] px-4 py-3 text-sm text-[#7a4b06]" : "mt-3 max-w-3xl rounded-card border border-[#cfe3d5] bg-[#e7f0ea] px-4 py-3 text-sm text-[#1f5a35]"}
        >
          {problem ? `Facturen staan nog uit: ${problem}` : "Facturen staan aan: betaalde bestellingen krijgen automatisch een factuur."}
        </p>
      </div>

      <section aria-labelledby="business-title" className="rounded-card border border-line bg-paper p-5 sm:p-6">
        <h2 id="business-title" className="mb-4 text-lg font-bold">Bedrijfsgegevens</h2>
        <BusinessForm value={business} editable={editable} />
      </section>

      <section aria-labelledby="invoicing-title" className="rounded-card border border-line bg-paper p-5 sm:p-6">
        <h2 id="invoicing-title" className="mb-4 text-lg font-bold">Btw en facturen</h2>
        <InvoicingForm value={invoicing} editable={editable} />
      </section>
    </div>
  );
}
