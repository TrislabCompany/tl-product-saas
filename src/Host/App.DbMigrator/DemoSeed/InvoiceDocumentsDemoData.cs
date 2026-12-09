using Mediator;
using Trislab.Modules.InvoiceDocuments.Contracts;
using Trislab.Modules.InvoiceDocuments.Contracts.v1.Customers;
using Trislab.Modules.InvoiceDocuments.Contracts.v1.Documents;
using Trislab.Modules.InvoiceDocuments.Contracts.v1.Items;
using Trislab.Modules.InvoiceDocuments.Contracts.v1.Settings;
using Trislab.Modules.Parties.Contracts;
using Trislab.Modules.Parties.Contracts.v1.Parties;

namespace App.DbMigrator.DemoSeed;

/// <summary>
/// The demo data of the InvoiceDocuments module for one demo tenant (call it inside the tenant's scope), made through
/// the module's own commands, the way a user makes it: a made-up Slovenian issuer (the Slovenian rule pack is
/// registered), two customers (parties of the Parties demo data, with a customer profile), three items, and one
/// document of each kind and state: a pro forma, a paid invoice, an open invoice, a credit note to the paid one, and a
/// draft. Every name, number and account is invented; the tax number only passes the checksum. It runs once per
/// tenant: an issuer profile means the data is there. The parties come first (PartiesDemoData), because a customer is
/// a profile on a party. init-product deletes this file with the module.
/// </summary>
internal static class InvoiceDocumentsDemoData
{
    public static async Task<bool> SeedAsync(IMediator mediator, string tenantName, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(mediator);
        if (await mediator.Send(new GetIssuerProfileQuery(), cancellationToken) is not null)
        {
            return false;
        }

        await mediator.Send(new UpdateIssuerProfileCommand(
            Name: $"{tenantName} d.o.o.",
            AddressLine: "Demo street 1",
            PostalCode: "1000",
            City: "Ljubljana",
            CountryCode: "SI",
            TaxNumber: "SI12345679",
            Iban: "SI56 0000 0000 0000 000",
            Email: "billing@example.com",
            DefaultCurrency: "EUR",
            DefaultPaymentTermDays: 15), cancellationToken);

        var company = await CustomerOfAsync(mediator, PartyKind.Organization, "Example Builders Ltd", "office@example-builders.test", "SI10000011", "Pays within 15 days", cancellationToken);
        var household = await CustomerOfAsync(mediator, PartyKind.Person, "Marko Sample", "marko@sample.test", null, null, cancellationToken);

        var consulting = await mediator.Send(new CreateItemCommand("Consulting", "One hour of consulting", "h", 60m, "S"), cancellationToken);
        var hosting = await mediator.Send(new CreateItemCommand("Website hosting", "Hosting for one month", "month", 25m, "S"), cancellationToken);
        var guide = await mediator.Send(new CreateItemCommand("Printed guide", "A printed user guide", "pcs", 15m, "R1"), cancellationToken);

        var proForma = await DraftAsync(mediator, DocumentType.ProForma, company, null, cancellationToken, (consulting, 10m));
        await mediator.Send(new IssueDocumentCommand(proForma), cancellationToken);

        var paid = await DraftAsync(mediator, DocumentType.Invoice, company, null, cancellationToken, (consulting, 4m), (hosting, 1m));
        await mediator.Send(new IssueDocumentCommand(paid), cancellationToken);
        await mediator.Send(new MarkDocumentPaidCommand(paid), cancellationToken);

        var open = await DraftAsync(mediator, DocumentType.Invoice, household, null, cancellationToken, (guide, 2m), (hosting, 1m));
        await mediator.Send(new IssueDocumentCommand(open), cancellationToken);

        var creditNote = await DraftAsync(mediator, DocumentType.CreditNote, company, paid, cancellationToken, (consulting, 1m));
        await mediator.Send(new IssueDocumentCommand(creditNote), cancellationToken);

        await DraftAsync(mediator, DocumentType.Invoice, household, null, cancellationToken, (consulting, 2m));

        return true;
    }

    /// <summary>
    /// Gives the demo party of that name a customer profile and returns its <c>PartyId</c>, which is the customer's id.
    /// The party is the one the Parties demo data made; when the tenant already had other parties that data was
    /// skipped, so the party is created here (made-up data) instead. A tax number that passes the Slovenian checksum
    /// is set, since the rule pack checks a customer's.
    /// </summary>
    private static async Task<Guid> CustomerOfAsync(
        IMediator mediator, PartyKind kind, string partyName, string email, string? taxNumber, string? note, CancellationToken cancellationToken)
    {
        var parties = await mediator.Send(new GetPartiesQuery(Search: partyName, PageSize: 5), cancellationToken);
        var party = parties.Items.FirstOrDefault(p => p.Name == partyName);
        if (party is null)
        {
            var created = await mediator.Send(new CreatePartyCommand(
                kind, partyName, email, null, taxNumber, "Sample road 10", "2000", "Maribor", "SI", "sl-SI", null), cancellationToken);
            return await mediator.Send(new CreateCustomerCommand(created, note), cancellationToken);
        }

        if (taxNumber is not null && party.TaxNumber != taxNumber)
        {
            await mediator.Send(new UpdatePartyCommand(
                party.Id, party.Name, party.Email, party.Phone, taxNumber, party.AddressLine, party.PostalCode, party.City,
                party.CountryCode, party.Language, party.OrganizationId), cancellationToken);
        }

        return await mediator.Send(new CreateCustomerCommand(party.Id, note), cancellationToken);
    }

    private static ValueTask<Guid> DraftAsync(
        IMediator mediator,
        DocumentType type,
        Guid customerId,
        Guid? referenceDocumentId,
        CancellationToken cancellationToken,
        params (Guid ItemId, decimal Quantity)[] lines) =>
        mediator.Send(
            new CreateDocumentDraftCommand(
                type,
                customerId,
                Currency: null,
                DueDate: null,
                Notes: null,
                referenceDocumentId,
                lines.Select(l => new DocumentLineInput(l.ItemId, null, l.Quantity, null, null, null)).ToList()),
            cancellationToken);
}
