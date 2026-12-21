using Google.Protobuf.Reflection;

namespace ScDataTunnel.Core.Protos;

/// <summary>
/// Finds the fields the game sends in full only when they change: singular message fields whose
/// type has an integer <c>revision</c> field, such as <c>actor.state.tracked_contract</c>
/// (<c>ActorContract { revision, optional details }</c>). Between changes the game sends only the
/// revision, so the store keeps the last full value while the revision stays the same.
/// </summary>
public static class RevisionedFields
{
    public const string RevisionField = "revision";

    /// <summary>
    /// JSON paths (proto field names) of the revisioned fields under <paramref name="response"/>;
    /// the first element is the section name.
    /// </summary>
    public static IReadOnlyList<string[]> Find(MessageDescriptor response)
    {
        var result = new List<string[]>();
        var path = new List<string>();
        var visiting = new HashSet<string>();

        void Visit(MessageDescriptor message)
        {
            // Recursive types are walked only once per branch.
            if (!visiting.Add(message.FullName)) return;
            foreach (var field in message.Fields.InFieldNumberOrder())
            {
                if (field.FieldType != FieldType.Message || field.IsRepeated || field.IsMap) continue;
                path.Add(field.Name);
                if (HasRevision(field.MessageType)) result.Add([.. path]);
                else Visit(field.MessageType);
                path.RemoveAt(path.Count - 1);
            }
            visiting.Remove(message.FullName);
        }

        Visit(response);
        return result;
    }

    private static bool HasRevision(MessageDescriptor message) =>
        message.FindFieldByName(RevisionField) is { IsRepeated: false } field
        && field.FieldType is FieldType.UInt32 or FieldType.UInt64 or FieldType.Int32 or FieldType.Int64;
}
